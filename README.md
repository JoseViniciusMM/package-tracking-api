# API de Rastreamento de Encomendas (WS-10)

API de rastreamento logístico B2B dividida em **três microsserviços Node.js**: REST com Open-API, GraphQL e WebSocket. Ela recebe eventos de movimentação de várias origens, monta a linha do tempo correta de cada pacote, mantém o estado atual coerente, recalcula a previsão de entrega e transmite as mudanças em tempo real.

Projeto da disciplina **Web Services**, 4º semestre do **CST em Análise e Desenvolvimento de Sistemas** do **IFRO Campus Vilhena** (2026/2).

![Node.js](https://img.shields.io/badge/Node.js-339933?logo=nodedotjs&logoColor=white)
![Express](https://img.shields.io/badge/Express_5-000000?logo=express&logoColor=white)
![GraphQL](https://img.shields.io/badge/Apollo_GraphQL-311C87?logo=apollographql&logoColor=white)
![WebSocket](https://img.shields.io/badge/WebSocket-ws-010101)
![Prisma](https://img.shields.io/badge/Prisma-2D3748?logo=prisma&logoColor=white)
![PostgreSQL](https://img.shields.io/badge/PostgreSQL_17-4169E1?logo=postgresql&logoColor=white)
![Docker](https://img.shields.io/badge/Docker_Compose-2496ED?logo=docker&logoColor=white)

---

## Sumário

- [O problema](#o-problema)
- [Arquitetura](#arquitetura)
- [Tecnologias](#tecnologias)
- [Como o serviço lida com o tempo](#como-o-serviço-lida-com-o-tempo)
- [Autenticação](#autenticação)
- [Como executar](#como-executar)
- [MS-A · REST + Open-API](#ms-a--rest--open-api)
- [MS-B · GraphQL](#ms-b--graphql)
- [MS-C · WebSocket](#ms-c--websocket)
- [Simulador de eventos](#simulador-de-eventos)
- [Testes](#testes)
- [Estrutura do repositório](#estrutura-do-repositório)
- [Status do projeto](#status-do-projeto)

---

## O problema

Uma encomenda que sai de Cuiabá para Vilhena passa por coleta, triagem, transferência entre unidades, rota de entrega e às vezes devolução. Cada etapa gera um **evento de movimentação** vindo de um dispositivo diferente: coletor do motorista, esteira do centro de triagem, app do entregador.

A dificuldade é que **o tempo trai o sistema**:

- o coletor ficou sem sinal e sincronizou horas depois, então o evento "saiu para entrega" chega **depois** do "entregue";
- a esteira reenviou o mesmo lote por causa de um timeout, e o pacote ganharia **eventos duplicados**;
- um caminhão quebrou e o pacote está há dois dias **sem nenhum evento**: a ausência de sinal é o próprio problema, e o sistema precisa perceber sozinho.

Por isso o foco do projeto não é o CRUD, e sim a arquitetura em volta: ordenação, deduplicação, estado, janelas de tempo, previsão e transmissão.

## Arquitetura

```mermaid
flowchart LR
    subgraph Clientes
        ERP[ERP do remetente]
        COL[Coletores e esteiras]
        PAINEL[Painel / navegador]
        DEST[Destinatário final]
    end

    subgraph Serviços
        A["MS-A · REST + Open-API<br/>:3000"]
        W["Worker<br/>varredura e consolidação"]
        B["MS-B · GraphQL<br/>:4000"]
        C["MS-C · WebSocket<br/>:5000"]
    end

    DB[(PostgreSQL<br/>banco compartilhado)]

    ERP -- chave de API --> A
    COL -- eventos / lote --> A
    PAINEL -- sessão BetterAuth --> A
    DEST -- rastreio público --> A
    PAINEL -- consultas --> B
    PAINEL <-- tempo real --> C

    A --> DB
    W --> DB
    B --> DB
    C --> DB
```

| Serviço | Pasta | Porta | Responsabilidade |
|---|---|---|---|
| **MS-A** | [`ms-a-rest`](ms-a-rest) | `3000` | Porta de entrada: cadastro, login, chaves de API, despacho de pacotes, ingestão de eventos e consulta de estado. Documentado com Swagger UI. |
| **Worker** | [`ms-a-rest/src/worker.js`](ms-a-rest/src/worker.js) | — | Processo separado da API, com a mesma imagem: varredura de ausência de sinal e consolidação do histórico. |
| **MS-B** | [`ms-b-graphql`](ms-b-graphql) | `4000` | Consulta flexível de pacotes, linha do tempo e ocorrências, com filtros combinados e paginação por cursor. |
| **MS-C** | [`ms-c-websocket`](ms-c-websocket) | `5000` | Transmite movimentação, recálculo de previsão e ocorrências em tempo real, com autorização por canal. |

Os três serviços usam **o mesmo schema Prisma e as mesmas migrations** e, na integração, **o mesmo banco PostgreSQL**. Por isso compartilham as tabelas do BetterAuth e das chaves de API: um logout ou uma chave revogada vale na hora para os três.

## Tecnologias

| Camada | Tecnologia |
|---|---|
| Runtime | Node.js (ES Modules) |
| API REST | Express 5 |
| Documentação | Open-API 3 (`openapi.yaml`) + Swagger UI |
| GraphQL | Apollo Server 5 + DataLoader |
| Tempo real | `ws` (WebSocket nativo) |
| Persistência | Prisma ORM 7 com `@prisma/adapter-pg` sobre PostgreSQL 17 |
| Autenticação | BetterAuth (sessão persistida) + chaves de API próprias |
| Validação | Zod |
| Testes | `node:test` (test runner nativo do Node) |
| Ambiente | Docker Compose (aplicação + PostgreSQL) |

## Como o serviço lida com o tempo

Este é o eixo do projeto: **estado efêmero e temporal**.

**Dois instantes em todo evento.** Cada evento tem `ocorridoEm` (quando o fato aconteceu, informado pela origem) e `recebidoEm` (quando o servidor recebeu). A linha do tempo é ordenada pelo primeiro; a auditoria usa o segundo.

**Eventos fora de ordem.**
- Um evento atrasado é aceito e entra na posição certa da linha do tempo. Ele nunca é rejeitado por ser antigo.
- O estado vigente é recalculado a partir da linha do tempo completa, usando a máquina de estados ([`maquinaEstados.js`](ms-a-rest/src/domain/maquinaEstados.js)). Assim, um "saiu para entrega" que chega depois do "entregue" não faz o pacote voltar.
- Evento com `ocorridoEm` no futuro, além da tolerância de relógio (`TOLERANCIA_RELOGIO_SEGUNDOS`, padrão 300 s), responde `422`.
- Evento que chega mais de `LIMITE_ATRASO_CHEGADA_HORAS` (padrão 6 h) depois de ocorrer é aceito, mas marcado como suspeito.

**Duplicação e idempotência.**
- Com o identificador estável da origem (`idOrigem`), o mesmo evento reenviado responde `200` com o registro que já existe e não cria outro.
- Sem esse identificador, a deduplicação usa uma chave natural (pacote, tipo, unidade e instante de ocorrência), garantida por restrição de unicidade no banco.
- A ingestão em lote (`POST /v1/eventos/lote`) devolve o resultado item a item: aceitos, duplicados e rejeitados com o motivo. Um item ruim não derruba o lote.

**Ausência de sinal.** O worker faz uma **varredura periódica** (`VARREDURA_INTERVALO_SEGUNDOS`, padrão 60 s). Um pacote que passou do tempo máximo sem evento para o seu estado ganha uma ocorrência `PARADO`; com um limite maior, ela vira `EXTRAVIO_SUSPEITO`. A ocorrência não se repete a cada varredura e é encerrada sozinha quando chega um evento novo.

**Previsão de entrega.** A previsão sai da rota planejada e do tempo médio observado por trecho. Ela é recalculada no despacho, a cada evento relevante, tentativa frustrada, redirecionamento e ocorrência aberta. Cada versão fica guardada com o motivo e a diferença em relação à anterior.

**Retenção e agregação.** A consolidação (`CONSOLIDACAO_INTERVALO_MINUTOS`, padrão 60 min) agrega os tempos por trecho. Os eventos de pacotes encerrados com mais de `RETENCAO_EVENTOS_DIAS` (padrão 180) são apagados depois de consolidados. Ela é idempotente e nunca roda dentro de uma requisição HTTP.

**Tudo em UTC.** Todo instante é gravado e transmitido em ISO 8601 com fuso explícito.

## Autenticação

São **dois planos de autenticação**, porque quem consome a API são outros sistemas, que não guardam cookie nem fazem login:

| Plano | Quem usa | Mecanismo | Para quê |
|---|---|---|---|
| **Gestão** | pessoa, no painel | Sessão BetterAuth (cookie) | Cadastro, login, criar e revogar chaves de API |
| **Consumo** | sistema cliente | `Authorization: Bearer <chave>` | Despachar pacotes, ingerir eventos, consultar rastreio e previsões |

- **Chaves de API:** no banco fica só o hash. O segredo aparece uma única vez, na criação, e a chave tem prefixo visível, escopo (`leitura` ou `leitura_escrita`), registro de último uso e revogação imediata.
- **Papéis:** o `remetente` despacha e consulta os próprios pacotes; o `operador` ingere eventos de qualquer pacote da malha.
- **Isolamento:** acessar o pacote de outro remetente responde `404`, nunca `403`, para não revelar que o recurso existe.
- **Rota pública:** `GET /v1/rastreio/:codigo` não exige login, porque o destinatário final não é cliente da plataforma. Ela devolve uma visão reduzida, sem dados do remetente, endereço completo ou valor declarado.
- **Entre os serviços:** só o MS-A expõe cadastro e login. O MS-B e o MS-C validam o cookie ou a chave consultando o banco. O MS-C valida no *handshake* e recusa antes do *upgrade*.

> **Por que sessão persistida e não JWT?** Em microsserviços o comum é JWT, porque cada serviço valida o token pela assinatura, sem ir ao banco. O custo é que um token continua valendo até expirar, e revogar antes exige uma lista de bloqueio compartilhada. Como aqui os três serviços já compartilham o banco, a sessão persistida sai mais barata e dá **revogação imediata**: o MS-C revalida as conexões abertas a cada 10 s e derruba quem fez logout ou teve a chave revogada.

## Como executar

### Pré-requisitos

- [Docker](https://www.docker.com/) com Docker Compose
- [Node.js](https://nodejs.org/) 22+ (só para rodar fora do Docker, o simulador e os testes)

### Rodar um serviço sozinho

Cada microsserviço sobe isolado, com o próprio PostgreSQL. Na primeira subida, o container aplica as migrations e roda o seed (se o banco estiver vazio).

```bash
cd ms-a-rest            # ou ms-b-graphql, ou ms-c-websocket
cp .env.example .env    # opcional: o compose já tem valores padrão
docker compose up -d --build
```

| Serviço | Endereço | PostgreSQL no host |
|---|---|---|
| MS-A | Swagger UI em <http://localhost:3000/docs> | `localhost:5434` |
| MS-B | Apollo Sandbox em <http://localhost:4000/graphql> | `localhost:5435` |
| MS-C | `ws://localhost:5000/ws` | `localhost:5436` |

Todos respondem em `/health`. As portas do banco são diferentes para os três poderem rodar ao mesmo tempo sem conflito.

Para ver as chaves de API geradas pelo seed (elas só aparecem uma vez):

```bash
docker compose logs api        # no MS-A; no MS-B é "graphql", no MS-C é "websocket"
```

### Rodar os três integrados

Na integração, o MS-B e o MS-C usam o banco do MS-A.

1. Suba o MS-A com Docker, como acima. O banco fica em `localhost:5434`.
2. Em `ms-b-graphql` e `ms-c-websocket`, copie o `.env.example` para `.env` e troque a porta do `DATABASE_URL` para `5434`:
   ```env
   DATABASE_URL="postgresql://postgres:postgres@localhost:5434/ws10?schema=public"
   ```
   Mantenha o mesmo `BETTER_AUTH_SECRET` do MS-A.
3. Rode cada um fora do Docker:
   ```bash
   npm install
   npm run db:generate
   npm run dev
   ```

Como o schema e as migrations são os mesmos, não é preciso migrar de novo. Um evento enviado ao MS-A aparece no MS-B e é transmitido pelo MS-C.

### Rodar sem Docker

Com um PostgreSQL próprio, ajuste o `DATABASE_URL` no `.env` e rode:

```bash
npm install
npm run db:deploy     # aplica as migrations
npm run seed          # massa de teste (apaga e recria os dados)
npm run dev           # no MS-A, rode também "npm run worker" em outro terminal
```

### Usuários do seed

| E-mail | Senha | Papel |
|---|---|---|
| `operador@ws10.dev` | `operador123` | operador |
| `loja@ws10.dev` | `loja12345` | remetente "Loja Exemplo" |
| `outra@ws10.dev` | `outra12345` | remetente "Outra Loja" |

O login é feito em `POST /api/auth/sign-in/email` no MS-A. O seed também cria rotas, unidades, chaves de API e pacotes em vários estados, incluindo linhas do tempo com eventos fora de ordem e duplicados.

> São credenciais só de desenvolvimento. Em qualquer outro ambiente, troque o `BETTER_AUTH_SECRET` e não rode o seed.

### Variáveis de ambiente

| Variável | Padrão | Para quê |
|---|---|---|
| `PORT` | `3000` / `4000` / `5000` | Porta do serviço |
| `DATABASE_URL` | banco do compose | Conexão com o PostgreSQL |
| `DB_PORTA_HOST` | `5434` / `5435` / `5436` | Porta do PostgreSQL exposta no host |
| `CORS_ORIGIN` | `*` | Origens permitidas |
| `BETTER_AUTH_SECRET` | segredo de desenvolvimento | Assinatura das sessões (mínimo 32 caracteres, igual nos três) |
| `BETTER_AUTH_URL` | `http://localhost:3000` | URL do MS-A, onde fica a autenticação |
| `TOLERANCIA_RELOGIO_SEGUNDOS` | `300` | Quanto um evento pode estar "no futuro" antes de responder `422` |
| `LIMITE_ATRASO_CHEGADA_HORAS` | `6` | Atraso de chegada a partir do qual o evento é marcado como suspeito |
| `VARREDURA_INTERVALO_SEGUNDOS` | `60` | Intervalo da varredura de ausência de sinal (MS-A) |
| `CONSOLIDACAO_INTERVALO_MINUTOS` | `60` | Intervalo da consolidação do histórico (MS-A) |
| `RETENCAO_EVENTOS_DIAS` | `180` | Retenção dos eventos detalhados de pacotes encerrados |
| `SEED_ON_START` | `true` | Popula o banco na primeira subida do container |

## MS-A · REST + Open-API

A especificação fica versionada em [`ms-a-rest/openapi.yaml`](ms-a-rest/openapi.yaml) e é servida pela própria aplicação:

- Swagger UI: `GET /docs`
- Especificação: `GET /openapi.yaml` e `GET /openapi.json`

| Método | Rota | Acesso | Descrição |
|---|---|---|---|
| GET | `/v1/rastreio/:codigo` | público | Rastreio com visão reduzida para o destinatário |
| POST | `/v1/remetentes` | sessão | Cadastra o remetente com os prazos por serviço |
| GET | `/v1/remetentes/eu` | sessão ou chave | Dados do remetente autenticado |
| POST | `/v1/chaves` | sessão | Cria uma chave de API (o segredo aparece uma vez) |
| GET | `/v1/chaves` | sessão | Lista as chaves sem revelar os segredos |
| DELETE | `/v1/chaves/:id` | sessão | Revoga uma chave na hora |
| POST | `/v1/pacotes` | remetente | Despacha um pacote e devolve o código de rastreio |
| GET | `/v1/pacotes` | sessão ou chave | Lista pacotes com paginação por cursor e filtros |
| GET | `/v1/pacotes/:codigo` | sessão ou chave | Estado consolidado: último evento, unidade, previsão e ocorrências |
| DELETE | `/v1/pacotes/:codigo` | remetente | Cancela um pacote ainda não coletado |
| GET | `/v1/pacotes/:codigo/eventos` | sessão ou chave | Linha do tempo ordenada por `ocorridoEm`, paginada |
| POST | `/v1/pacotes/:codigo/eventos` | operador | Ingere um evento de movimentação |
| POST | `/v1/eventos/lote` | operador | Ingere um lote, com resultado item a item |
| GET | `/v1/pacotes/:codigo/previsao` | sessão ou chave | Previsão vigente e histórico de recálculos |
| POST | `/v1/pacotes/:codigo/tentativas` | operador | Registra tentativa de entrega frustrada |
| PATCH | `/v1/pacotes/:codigo/destino` | remetente | Redireciona o pacote para outro endereço |
| GET | `/v1/pacotes/:codigo/ocorrencias` | sessão ou chave | Anomalias detectadas para o pacote |
| GET | `/v1/rotas/:id` | sessão ou chave | Rota planejada com tempo médio por trecho, comparada com o realizado |

**Códigos de status:** `202` evento aceito · `200` duplicata reconhecida · `404` código inexistente ou de outro remetente · `409` transição de estado inválida · `422` entrada inválida.

O código de rastreio segue o formato `WS` + 8 dígitos + 1 dígito verificador + país, por exemplo `WS482913077BR`.

**Ciclo de vida do pacote:**

```
criado ──▶ coletado ──▶ em_transito ⇄ em_unidade ──▶ saiu_para_entrega ──▶ entregue
   │                         │                            │
   │                         │                            └──▶ tentativa_frustrada ──▶ (reagendamento)
   │                         ├──▶ extraviado
   │                         └──▶ devolvido_ao_remetente
   └──▶ cancelado
```

Exemplo de ingestão de evento com chave de operador:

```bash
curl -X POST http://localhost:3000/v1/pacotes/WS482913077BR/eventos \
  -H "Authorization: Bearer <chave-do-operador>" \
  -H "Content-Type: application/json" \
  -d '{
        "tipo": "chegou_em_unidade",
        "unidade": "CDD-VHA",
        "origem": "esteira-cdd-vha",
        "idOrigem": "esteira-01-778",
        "ocorridoEm": "2026-12-26T14:05:00Z"
      }'
```

Campos do evento: `tipo`, `unidade` (código da unidade) e `origem` (dispositivo emissor) são obrigatórios, assim como `ocorridoEm`. `idOrigem`, `latitude`, `longitude` e `recebedor` são opcionais. Os tipos aceitos são `coletado`, `saiu_da_unidade`, `chegou_em_unidade`, `saiu_para_entrega`, `entregue`, `tentativa_frustrada`, `devolvido_ao_remetente` e `extraviado`.

> O corpo completo de cada operação, com exemplos (inclusive de evento fora de ordem), está no Swagger UI.

## MS-B · GraphQL

Endpoint: `POST /graphql`. No navegador, `GET /graphql` abre o **Apollo Sandbox**. A autenticação é a mesma do MS-A: cookie de sessão ou `Authorization: Bearer <chave>`.

| Operação | Tipo | Descrição |
|---|---|---|
| `pacote(codigoRastreio)` | Query | Um pacote com estado, previsão, tentativas, ocorrências e eventos |
| `pacotes(...)` | Query | Filtros combinados: `estado`, `remetenteId`, `ufDestino`, `despachadoDe`, `despachadoAte`, `atrasados`, `semSinalHa` |
| `linhaDoTempo(codigoRastreio)` | Query | Eventos ordenados por `ocorridoEm`, paginados |
| `ocorrencias(tipo, aberta)` | Query | Ocorrências do remetente, ou da malha inteira para o operador |
| `encerrarOcorrencia(id, justificativa)` | Mutation | Só operador com chave de escrita |
| `saude` | Query | Diagnóstico sem autenticação |

- Todas as coleções usam **paginação por cursor** (`primeiros`, `cursor`, `paginaInfo`).
- Os resolvers usam **DataLoader** para evitar o problema N+1.
- Os erros seguem o padrão do GraphQL (`NOT_FOUND`, `FORBIDDEN`, `CONFLICT`...) e não vazam stack trace.
- Pacote de outro remetente devolve `null`, com o mesmo isolamento do MS-A.

Exemplo: pacotes atrasados há mais de 24 h sem sinal, com destino em Rondônia:

```graphql
query {
  pacotes(ufDestino: "RO", atrasados: true, semSinalHa: 24, primeiros: 10) {
    total
    arestas {
      no {
        codigoRastreio
        estado
        horasSemSinal
        previsaoVigente { entregaPrevista motivo diferencaHorasVersaoAnterior }
        ocorrencias { tipo abertaEm }
      }
    }
    paginaInfo { temProxima cursorFinal }
  }
}
```

## MS-C · WebSocket

Endpoint: `ws://localhost:5000/ws`. A autenticação acontece no *handshake*, com cookie de sessão ou `Authorization: Bearer <chave>`. Sem credencial válida, a conexão é recusada antes do *upgrade*.

**Canais:**

| Canal | Quem pode | O que recebe |
|---|---|---|
| `pacote:{codigo}` | dono do pacote ou operador | Movimentação e previsão de um pacote |
| `remetente:{id}` | o próprio remetente ou operador | Tudo da carteira do remetente |
| `unidade:{id ou código}` | só operador | Movimentação de uma unidade (ex.: `unidade:CDD-VHA`) |
| `ocorrencias:{remetenteId}` | o próprio remetente ou operador | Abertura e encerramento de ocorrências |

**Mensagens do cliente:** `inscrever`, `cancelar`, `canais` e `ping`.

```json
{ "tipo": "inscrever", "canal": "pacote:WS482913077BR", "desde": "2026-12-26T14:00:00Z" }
```

**Respostas do servidor** (campo `tipo`): `inscrito`, `estado` (estado consolidado logo após a inscrição), `recuperado`, `cancelado`, `canais`, `pong` e `erro`.

**Mudanças ao vivo** (campo `evento`):

| Evento | Quando chega |
|---|---|
| `pacote.movimentacao` | Novo evento de movimentação, com estado anterior, estado atual, unidade e posição |
| `pacote.previsao_recalculada` | A previsão de entrega foi recalculada |
| `ocorrencia.aberta` | Uma ocorrência foi aberta (ex.: pacote parado) |
| `ocorrencia.promovida` | Uma ocorrência de parado virou extravio suspeito |
| `ocorrencia.encerrada` | A ocorrência foi encerrada |

- **Recuperação na reconexão:** cada mensagem tem um `cursor`. Ao reconectar com `desde` igual ao último cursor, o servidor reenvia o que aconteceu durante a queda.
- **Batimento:** quadros ping/pong a cada 30 s derrubam conexões que sumiram sem fechar.
- **Revogação:** a cada 10 s as credenciais são revalidadas. Logout ou chave revogada fecham a conexão com o código `4401`.

Cliente de demonstração pelo terminal:

```bash
cd ms-c-websocket
npm run cliente -- --chave <chave-de-api> --canal pacote:WS482913077BR
```

## Simulador de eventos

O simulador gera a jornada de um pacote pela rota planejada. Ele é parte da entrega, porque sem ele não dá para demonstrar o eixo temporal do projeto.

No **MS-A**, os eventos vão pela API HTTP, como fariam os coletores e esteiras:

```bash
cd ms-a-rest
npm run simular -- --chave <chave-operador> --remetente <chave-remetente> --cenario fora-de-ordem
```

| Cenário | O que acontece |
|---|---|
| `normal` | Eventos em ordem |
| `fora-de-ordem` | "Entregue" chega antes de "saiu para entrega", e um par do meio vem invertido |
| `duplicado` | Cada evento vai duas vezes, mais um reenvio sem `idOrigem` (cai na chave natural) |
| `atrasado` | Uma coleta de 8 h atrás só sincroniza no fim: fora de ordem e suspeita |
| `lote` | Tudo num `POST /v1/eventos/lote` com duplicata e itens inválidos, reenviado |
| `parado` | Eventos de 40 h atrás: a próxima varredura abre a ocorrência `PARADO` |

Outras opções: `--codigo` (usa um pacote existente), `--destino VHA|JPR|PVH` e `--api` (URL do MS-A).

No **MS-C**, `npm run simular -- --cenario normal|fora-de-ordem|duplicado|parado` grava pelo mesmo caminho de ingestão direto no banco, para o MS-C ser demonstrável sozinho.

Para rodar a varredura e a consolidação na hora, sem esperar o worker:

```bash
npm run consolidar -- --varredura   # detecção de ausência de sinal + consolidação
npm run consolidar -- --purgar      # também apaga eventos além da retenção
```

## Testes

Cada serviço tem testes com o test runner nativo do Node:

```bash
npm test
```

| Serviço | Testes | O que cobrem |
|---|---|---|
| MS-A | 18 | Máquina de estados, código de rastreio e regras de domínio |
| MS-B | 18 | Máquina de estados, código de rastreio e regras de domínio |
| MS-C | 20 | Domínio e o servidor WebSocket |

## Estrutura do repositório

```
.
├── ms-a-rest/                 MS-A · REST + Open-API (+ worker)
│   ├── openapi.yaml           especificação Open-API (fonte única do Swagger)
│   ├── docs/RFP.md            enunciado completo do projeto
│   ├── prisma/                schema, migrations e seed
│   ├── scripts/               simulador.js e consolidar.js
│   ├── src/
│   │   ├── domain/            máquina de estados, previsão, código de rastreio
│   │   ├── jobs/              varredura e consolidação
│   │   ├── routes/ controllers/ services/ repositories/
│   │   ├── schemas/           validação com Zod
│   │   ├── middlewares/       autenticação, validação e erros
│   │   ├── server.js          API HTTP
│   │   └── worker.js          processo de jobs periódicos
│   └── test/
├── ms-b-graphql/              MS-B · GraphQL
│   └── src/graphql/           typeDefs, resolvers, loaders e contexto
└── ms-c-websocket/            MS-C · WebSocket
    ├── scripts/               cliente.js e simulador.js
    └── src/ws/                canais e transmissão
```

Cada pasta tem um `Dockerfile` e um `docker-compose.yml` próprios. O enunciado completo está em [`ms-a-rest/docs/RFP.md`](ms-a-rest/docs/RFP.md).

## Status do projeto

**Pronto**
- [x] MS-A com todos os endpoints, Open-API completa e Swagger UI
- [x] BetterAuth com dois planos de autenticação, chaves de API com hash e escopo, papéis e isolamento por remetente
- [x] Ingestão de eventos fora de ordem, deduplicação por `idOrigem` e chave natural, e ingestão em lote
- [x] Varredura de ausência de sinal, previsão recalculada com histórico e consolidação com retenção
- [x] MS-B com consultas de pacote, linha do tempo e ocorrências, paginação por cursor e DataLoader
- [x] MS-C com canais autorizados, recuperação na reconexão, batimento e revogação imediata
- [x] Docker Compose, seed e simulador de eventos

**Pendente**
- [ ] Webhooks assinados (`X-Signature`) com tentativas, histórico de entregas e receptor de demonstração. As tabelas `Webhook` e `EntregaWebhook` já existem no schema.
- [ ] Consultas `desempenhoRota` e `indicadoresSla` no MS-B

---

Desenvolvido por [José Vinícius](https://github.com/JoseViniciusMM) · Web Services · IFRO Campus Vilhena · 2026/2
