# WS-10 · MS-C — WebSocket

Microserviço **MS-C** do projeto **WS-10 — API de Rastreamento de Encomendas**.
Web Services · 4º semestre · CST em Análise e Desenvolvimento de Sistemas · IFRO Campus Vilhena · 2026/2.

| | |
|---|---|
| **RFP de referência** | [WS-10 — API de Rastreamento de Encomendas](docs/RFP.md) |
| **Microserviço** | MS-C — WebSocket |
| **Tecnologias** | WebSocket (`ws` ou Socket.IO) · autorização por canal |
| **Eixo do projeto** | Estado efêmero / temporal |
| **Repositórios do projeto** | [`ms-a-rest`](../ms-a-rest) · [`ms-b-graphql`](../ms-b-graphql) · `ms-c-websocket` (este) |

> **Documento de referência**
>
> O RFP completo está versionado neste repositório em [`docs/RFP.md`](docs/RFP.md).
> Ele descreve **o que** o serviço deve fazer, não **como** implementar — as decisões de projeto
> são responsabilidade de quem desenvolve e fazem parte da avaliação.

---

## Responsabilidade deste repositório

Transmite posição, mudança de estado e recálculo de previsão em tempo real para quem acompanha um pacote ou uma carteira.

---

## MS-C — WebSocket

Serviço de tempo real. O cliente se inscreve em um pacote ou na carteira inteira do remetente e passa a receber cada movimentação assim que ela é consolidada, sem precisar consultar o estado repetidamente.

### 7.1 Canais e mensagens

| Canal | Conteúdo transmitido |
|---|---|
| `pacote:{codigo}` | Cada novo evento consolidado, mudança de estado, coordenada atual e recálculo de previsão |
| `remetente:{id}` | Todos os eventos dos pacotes do remetente autenticado — para painéis de acompanhamento de carteira |
| `unidade:{id}` | Fluxo de entrada e saída de uma unidade operacional, para painel de centro de triagem |
| `ocorrencias:{remetenteId}` | Abertura e encerramento de anomalias: pacote parado, atraso relevante, extravio suspeito |

```
// exemplo de mensagem no canal pacote:{codigo}
{
  "evento": "pacote.movimentacao",
  "codigoRastreio": "BR482913077PT",
  "tipo": "chegou_em_unidade",
  "estadoAnterior": "em_transito",
  "estadoAtual": "em_unidade",
  "unidade": { "id": "un_vha_01", "nome": "CDD Vilhena", "uf": "RO" },
  "posicao": { "lat": -12.7406, "lng": -60.1458 },
  "ocorridoEm": "2026-09-15T14:32:07.412Z",
  "recebidoEm": "2026-09-15T16:04:51.008Z",
  "foraDeOrdem": true,
  "previsao": {
    "entregaPrevista": "2026-09-17T18:00:00.000Z",
    "anterior": "2026-09-17T12:00:00.000Z",
    "motivo": "atraso_trecho"
  }
}
```

### 7.2 Requisitos

- Autenticação no momento do handshake — conexão sem sessão válida é recusada.
- Autorização por canal: um remetente não recebe eventos de pacote que não é seu; o canal de unidade exige papel de operador.
- Salas ou canais, com inscrição e cancelamento de inscrição.
- Reconexão com recuperação do estado atual ao reconectar — ao voltar, o cliente recebe o estado consolidado do pacote e os eventos ocorridos durante a queda, não apenas os novos.
- Eventos fora de ordem transmitidos com a marcação `foraDeOrdem`, para que a interface possa reinserir o item na posição correta da linha do tempo em vez de simplesmente empilhar no topo.
- **Demonstrável sem interface própria:** a conexão, a inscrição em canal e o recebimento de eventos devem ser verificáveis por ferramenta de linha de comando (por exemplo `wscat`) ou por cliente de teste que suporte WebSocket. Não é exigida página HTML nem qualquer front-end.

---

## Contexto do produto

Uma encomenda que sai de um centro de distribuição em Cuiabá e chega a um destinatário em Vilhena passa por dezenas de mãos: coleta, triagem, transferência entre filiais, carregamento em rota, tentativa de entrega, eventual devolução. Cada uma dessas etapas gera um **evento de movimentação** emitido por um dispositivo diferente — coletor do motorista, esteira do centro de triagem, aplicativo do entregador. O transportador precisa consolidar tudo isso em uma linha do tempo única e confiável, e o cliente final precisa saber uma única coisa: onde está e quando chega.

A dificuldade central é que **o tempo trai o sistema**. O coletor do entregador ficou sem sinal na estrada e só sincronizou três horas depois, então o evento "saiu para entrega" chega ao servidor *depois* do evento "entregue". A esteira do centro de triagem reenviou o mesmo lote duas vezes por causa de um timeout, e o pacote agora tem dois registros idênticos de "chegou à unidade". Um caminhão quebrou e um pacote está há dois dias sem nenhum evento novo — ninguém emitiu um sinal de "parado", a ausência de sinal *é* o problema, e o sistema precisa perceber sozinho.

Some-se a isso a previsão de entrega, que não é um campo estático: ela é recalculada a cada evento relevante e precisa refletir atrasos sem oscilar de forma absurda. E o histórico cresce sem parar — milhões de eventos por mês, dos quais quase ninguém consulta os de seis meses atrás em detalhe, mas todos precisam continuar existindo de forma agregada para relatório de desempenho por rota.

Construir uma **API de rastreamento logístico** consumida por transportadoras, e-commerces e integradores (B2B). O sistema recebe eventos de movimentação de múltiplas origens, reconstrói a linha do tempo correta de cada pacote, mantém o estado atual coerente, calcula e recalcula a previsão de entrega, e transmite a posição em tempo real para quem estiver acompanhando.

### Recursos e operações centrais

| Recurso | Descrição | Operação característica |
|---|---|---|
| `remetente` | Cliente contratante que despacha encomendas; possui contrato, prazos acordados e chave de integração | cadastrar, listar pacotes |
| `pacote` | Encomenda identificada por código de rastreio, com origem, destino, peso, dimensões e serviço contratado | despachar, consultar estado |
| `evento` | Registro imutável de movimentação: tipo, unidade, coordenada, instante de ocorrência e instante de recebimento | ingerir individual ou em lote |
| `rota` | Sequência planejada de unidades entre origem e destino, com tempo médio por trecho | consultar, comparar planejado × realizado |
| `previsao` | Estimativa de entrega recalculada, com versão anterior preservada e motivo da mudança | recalcular, historiar |
| `tentativa` | Registro de tentativa de entrega frustrada, com motivo e reagendamento | registrar, reagendar |
| `ocorrencia` | Anomalia detectada pelo próprio serviço: pacote parado, extraviado, atraso relevante | abrir automaticamente, encerrar |

> **Escopo do domínio logístico**
>
> Não é objetivo simular fisicamente veículos nem integrar com operadores logísticos reais. Os eventos chegam pela API — a massa de teste e o simulador de emissão de eventos são de responsabilidade de quem desenvolve. O que está sendo avaliado é a **arquitetura do serviço em volta**: ordenação, deduplicação, estado, janelas de tempo, notificação e contrato.

---

## Marcos de entrega que envolvem este repositório

| Etapa | Marco | O que deve estar funcionando |
|---|---|---|
| **5** | MS-C — WebSocket | Rastreamento ao vivo com autorização por canal, reconexão com recuperação de estado e cliente de demonstração |
| **6** | Integração | Os três serviços operando juntos, com demonstração de evento fora de ordem, duplicata e detecção de pacote parado |
| **7** | Apresentação | Demonstração funcional ponta a ponta |

Os marcos completos do projeto estão na seção 11 do [RFP](docs/RFP.md).

---

## Stack obrigatória

Definida pela ementa da disciplina. Desvios precisam de autorização prévia do professor.

| Camada | Tecnologia |
|---|---|
| Runtime | Node.js |
| API REST | Express |
| Persistência | Prisma ORM sobre PostgreSQL |
| Autenticação | BetterAuth com adapter Prisma |
| Validação | Zod |
| Documentação | Open-API 3.x + Swagger UI |
| GraphQL | Servidor GraphQL à escolha, com resolvers sobre Prisma |
| WebSocket | `ws` ou Socket.IO |
| Ambiente | Docker Compose subindo a aplicação e o PostgreSQL |
| Versionamento | Git — repositório com commits ao longo do semestre, não um envio único |

---

## Como executar

```bash
docker compose up -d --build   # PostgreSQL + MS-C; o container roda as migrations e o seed (se o banco estiver vazio)
docker compose logs websocket | grep -A5 "Chaves de API"   # chaves geradas pelo seed (exibidas só uma vez)
```

Fora do Docker (Node 22+): `cp .env.example .env`, `docker compose up -d db`, `npm install`,
`npx prisma migrate deploy`, `npm run seed` e `npm run dev`.

| Item | Onde |
|---|---|
| Endpoint WebSocket | `ws://localhost:5000/ws` |
| Saúde | `http://localhost:5000/health` |
| Cliente de demonstração | `npm run cliente -- --chave <chave> --canal <canal>` |
| Simulador de eventos | `npm run simular -- --cenario normal\|fora-de-ordem\|duplicado\|parado` |

### Variáveis de ambiente

| Variável | Padrão | Uso |
|---|---|---|
| `PORT` | `5000` | Porta HTTP/WebSocket |
| `DATABASE_URL` | Postgres do compose (`5436` no host) | Na integração, aponte para o banco do MS-A |
| `BETTER_AUTH_SECRET` | segredo de desenvolvimento | Igual ao do MS-A, para validar o cookie de sessão |
| `BETTER_AUTH_URL` | `http://localhost:3000` | URL do MS-A (dono das rotas de login) |
| `SEED_ON_START` | `true` | Popula o banco na primeira subida |

### Demonstração com `wscat`

```bash
npx wscat -c ws://localhost:5000/ws -H "Authorization: Bearer <chave loja>"
> {"tipo":"inscrever","canal":"remetente:<remetenteId>"}
> {"tipo":"inscrever","canal":"pacote:WS139751065BR","desde":"2026-12-01T00:00:00.000Z"}
> {"tipo":"cancelar","canal":"pacote:WS139751065BR"}
```

Em outro terminal, `npm run simular -- --cenario fora-de-ordem` gera eventos que chegam ao vivo.
O `remetenteId` vem na mensagem `boas-vindas` logo após conectar.

### Protocolo

**Handshake:** `Authorization: Bearer <chave de API>` ou o cookie de sessão do BetterAuth (login feito no MS-A).
Sem credencial válida o servidor responde **HTTP 401 antes do upgrade** — a conexão nunca vira WebSocket.

**Cliente → servidor**

| Mensagem | Efeito |
|---|---|
| `{"tipo":"inscrever","canal":"pacote:{codigo}","desde":"<ISO>"}` | Inscreve; `desde` é opcional (ver reconexão) |
| `{"tipo":"cancelar","canal":"..."}` | Cancela a inscrição |
| `{"tipo":"canais"}` | Lista as inscrições da conexão |
| `{"tipo":"ping"}` | Responde `pong` |

**Servidor → cliente:** mensagens de controle têm `tipo` (`boas-vindas`, `inscrito`, `cancelado`, `estado`,
`recuperado`, `erro`); mensagens de dados têm `evento` (`pacote.movimentacao`, `pacote.previsao_recalculada`,
`ocorrencia.aberta`, `ocorrencia.promovida`, `ocorrencia.encerrada`), o `canal` e um `cursor` (instante de chegada).

**Autorização por canal:** pacote de outro remetente ou carteira alheia respondem `canal_nao_encontrado`
(não revela que existe); `unidade:{id ou código}` exige papel `operador`; o operador acompanha a malha inteira.

**Reconexão:** ao se inscrever em `pacote:{codigo}` o cliente sempre recebe o `estado` consolidado. Enviando
`desde` = `cursor` da última mensagem recebida, o servidor reenvia (com `reenvio: true`) tudo o que aconteceu
no canal durante a queda e fecha com `recuperado`. O `scripts/cliente.js` faz isso sozinho ao reconectar.

**Revogação:** a credencial de cada conexão é revalidada a cada 10 s; sessão encerrada ou chave revogada
fecha a conexão com o código `4401`.

### Decisões de projeto

- **Como o MS-C fica sabendo das mudanças:** varre o banco compartilhado a cada 1 s (eventos por `recebidoEm`,
  previsões por `calculadaEm`, ocorrências por abertura/promoção/encerramento), relendo uma janela de 30 s
  para não perder transações longas e deduplicando pelo id. Sem fila e sem alterar o schema: o MS-C funciona
  sozinho (com o simulador próprio) e integrado (eventos ingeridos pelo MS-A aparecem igual). O estado vive
  no banco; reiniciar o MS-C não perde nada.
- **Sessão persistida e não JWT:** os três serviços leem as mesmas tabelas do BetterAuth e de chaves, então a
  revogação vale na hora, inclusive derrubando conexões abertas.
- **`estadoAnterior`/`estadoAtual`** são reconstruídos pela mesma função de domínio do MS-A
  (`reconstruirEstado`), com a linha do tempo que existia quando o evento chegou — por isso um evento fora de
  ordem mostra `entregue → entregue`: ele entra na linha do tempo mas não retrocede o estado.

---

## Entregáveis e regras

1. **Repositório Git** com os três microserviços e histórico de commits.
2. **Especificação Open-API** versionada no repositório e servida via Swagger UI.
3. **Docker Compose** que sobe aplicação e banco.
4. **README** com instruções de instalação, variáveis de ambiente, comandos de migration e seed.
5. **Massa de teste** (seed) com pacotes em todos os estados, rotas, unidades e linhas do tempo contendo eventos fora de ordem e duplicados.
6. **Apresentação** com demonstração funcional ponta a ponta.

> **Independência entre projetos**
>
> Cada serviço é avaliado **isoladamente**. Toda entrada externa precisa ser demonstrável pelo Swagger, por `curl` ou por massa de teste própria. Integração com o projeto de colega, se houver, é **bônus opcional** e jamais pode ser pré-requisito da apresentação.

- Trabalho **individual**. Discussão entre colegas é bem-vinda; código compartilhado, não.
- Repositório Git com histórico distribuído ao longo do semestre. Commit único na véspera é penalizado.
- Uso de assistentes de IA é permitido, mas o aluno precisa **explicar qualquer trecho** do próprio código quando questionado na apresentação.
- Bibliotecas de terceiros são livres para a tarefa-fim (cálculo de distância, manipulação de datas e fusos, geração de código de rastreio). O que não pode é terceirizar a arquitetura do serviço.
- O simulador de emissão de eventos — capaz de gerar eventos fora de ordem e duplicados sob demanda — é parte da entrega, porque sem ele o eixo do projeto não é demonstrável.
- O serviço deve subir com um comando, a partir do README, em máquina limpa.

---

RFP WS-10 · API de Rastreamento de Encomendas · Web Services (WS) — 4º semestre · CST em Análise e Desenvolvimento de Sistemas · IFRO Campus Vilhena · período letivo 2026/2
