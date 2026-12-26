# WS-10 · MS-A — REST + Open-API

Microserviço **MS-A** do projeto **WS-10 — API de Rastreamento de Encomendas**.
Web Services · 4º semestre · CST em Análise e Desenvolvimento de Sistemas · IFRO Campus Vilhena · 2026/2.

| | |
|---|---|
| **RFP de referência** | [WS-10 — API de Rastreamento de Encomendas](docs/RFP.md) |
| **Microserviço** | MS-A — REST + Open-API |
| **Tecnologias** | REST · Open-API 3.x · Swagger UI · BetterAuth · Prisma |
| **Eixo do projeto** | Estado efêmero / temporal |
| **Repositórios do projeto** | `ms-a-rest` (este) · [`ms-b-graphql`](../ms-b-graphql) · [`ms-c-websocket`](../ms-c-websocket) |

> **Documento de referência**
>
> O RFP completo está versionado neste repositório em [`docs/RFP.md`](docs/RFP.md).
> Ele descreve **o que** o serviço deve fazer, não **como** implementar — as decisões de projeto
> são responsabilidade de quem desenvolve e fazem parte da avaliação.

---

## Responsabilidade deste repositório

Porta de entrada: cadastro de remetentes e pacotes, ingestão de eventos de movimentação, consulta do estado atual. Documentado em Swagger.

---

## MS-A — API REST documentada em Open-API

Serviço principal. Expõe a API pública do produto, persiste em banco relacional via Prisma e é integralmente documentado em Open-API, com Swagger UI navegável.

### 4.1 Endpoints mínimos

| Método | Rota | Descrição |
|---|---|---|
| POST | `/v1/remetentes` | Cadastra um remetente contratante com prazos acordados por serviço |
| POST | `/v1/pacotes` | Despacha um pacote e devolve o código de rastreio gerado |
| GET | `/v1/pacotes` | Lista pacotes do remetente autenticado, com paginação por cursor e filtro por estado, período e destino |
| GET | `/v1/pacotes/:codigo` | Estado atual consolidado: último evento, unidade atual, previsão vigente e ocorrências abertas |
| GET | `/v1/pacotes/:codigo/eventos` | Linha do tempo ordenada por instante de ocorrência, paginada |
| POST | `/v1/pacotes/:codigo/eventos` | Ingere um evento de movimentação isolado, com instante de ocorrência informado pela origem |
| POST | `/v1/eventos/lote` | Ingere um lote de eventos de várias origens, devolvendo aceitos, duplicados e rejeitados individualmente |
| GET | `/v1/pacotes/:codigo/previsao` | Previsão vigente e histórico de recálculos com motivo de cada mudança |
| POST | `/v1/pacotes/:codigo/tentativas` | Registra tentativa de entrega frustrada com motivo e nova data prevista |
| PATCH | `/v1/pacotes/:codigo/destino` | Redireciona o pacote para novo endereço, invalidando a rota planejada |
| GET | `/v1/pacotes/:codigo/ocorrencias` | Anomalias detectadas pelo serviço para este pacote |
| GET | `/v1/rotas/:id` | Rota planejada com tempo médio por trecho e comparação com o realizado |
| DELETE | `/v1/pacotes/:codigo` | Cancela o despacho de um pacote que ainda não foi coletado |
| POST | `/v1/chaves` | Cria uma chave de API; o segredo é devolvido uma única vez |
| GET | `/v1/chaves` | Lista as chaves do dono autenticado, sem revelar os segredos |
| DELETE | `/v1/chaves/:id` | Revoga uma chave imediatamente |

### 4.2 Ciclo de vida do pacote

```
criado ──▶ coletado ──▶ em_transito ⇄ em_unidade ──▶ saiu_para_entrega ──▶ entregue
   │            │              │                            │
   │            │              │                            ├──▶ tentativa_frustrada ──┐
   │            │              │                            │            ▲             │
   │            │              │                            └────────────┴─────────────┘
   │            │              │                                   (reagendamento)
   │            │              ├──▶ extraviado
   │            │              └──▶ devolvido_ao_remetente
   └──▶ cancelado
```

A ingestão de um evento responde `202 Accepted` com o identificador do evento e o estado resultante do pacote. Um evento que chega fora de ordem **não** pode retroceder o estado atual: ele entra na linha do tempo na posição correta pelo instante de ocorrência, mas o estado vigente continua sendo o do evento mais recente conhecido. Um evento duplicado responde `200 OK` com o registro já existente, nunca cria um segundo registro.

### 4.3 Requisitos da especificação Open-API

- Todos os endpoints descritos, com parâmetros, corpo de requisição e respostas.
- Schemas reutilizáveis em `components` — sem repetir a definição de `Pacote` e `Evento` em cada rota.
- Distinção explícita e documentada entre `ocorridoEm` (instante do fato, informado pela origem) e `recebidoEm` (instante em que o servidor recebeu). Os dois campos são obrigatórios em toda resposta de evento.
- Códigos de status corretos e coerentes: `202` para aceite de evento, `200` para duplicata reconhecida, `404` para código de rastreio inexistente, `409` para transição de estado inválida, `422` para entrada inválida.
- Respostas parciais na ingestão em lote: a rota devolve o resultado item a item, não falha o lote inteiro por causa de um evento ruim.
- Exemplos de requisição e resposta em cada operação, incluindo pelo menos um exemplo de evento fora de ordem.
- Swagger UI servido pela própria aplicação e acessível no navegador.
- Validação de entrada com Zod, alinhada aos schemas declarados na especificação.

## Autenticação e autorização

> **Obrigatório em todos os projetos**
>
> A autenticação faz parte da ementa (Tópico 3 da ementa) e deve usar **BetterAuth** com adapter Prisma — não implementar JWT artesanal.

### 5.1 Dois planos de autenticação

Este serviço é consumido por **outros sistemas** — o ERP do remetente, o coletor da unidade, o sistema da transportadora parceira — e não por pessoas em navegador. Exigir apenas sessão de navegador seria incoerente: um backend cliente não guarda cookie nem faz login interativo. A solução são dois planos distintos de autenticação, com finalidades separadas.

| Plano | Quem usa | Mecanismo | Para quê |
|---|---|---|---|
| **Gestão** | pessoa, no painel | Sessão BetterAuth (cookie) | Cadastrar-se, criar e revogar chaves de API, consultar histórico e configurar webhooks |
| **Consumo** | sistema cliente | Cabeçalho `Authorization: Bearer <chave>` | Operar o produto: despachar pacotes, ingerir eventos de movimentação, consultar rastreio e previsões |

- As rotas de **gestão** — cadastro, login, criação e revogação de chaves, configuração de webhooks — exigem sessão BetterAuth.
- As rotas de **consumo** — as operações do produto — aceitam chave de API no cabeçalho `Authorization`.
- Os dois caminhos resolvem para o **mesmo dono**. O isolamento por cliente vale igual nos dois planos: o que a chave enxerga é exatamente o que a sessão do seu dono enxergaria, nem mais, nem menos.

### 5.2 Autenticação entre os três microserviços

- Os três serviços compartilham o mesmo PostgreSQL e, portanto, as mesmas tabelas do BetterAuth e de chaves de API.
- O **MS-A** é o único que expõe as rotas de cadastro e login.
- **MS-B** e **MS-C** não expõem rotas de autenticação: resolvem a sessão a partir do cookie ou validam a chave de API, consultando o banco via Prisma.
- O **MS-C** valida no *handshake* da conexão WebSocket e recusa antes do *upgrade*.
- Encerrar a sessão ou revogar uma chave vale imediatamente para os três serviços, inclusive derrubando conexões WebSocket abertas.

> **Por que sessão persistida e não JWT**
>
Em arquitetura de microserviços o usual é JWT, porque cada serviço valida o token pela assinatura sem precisar tocar no banco. O custo desse desenho é que um token válido continua valendo até expirar, e revogar antes disso exige manter uma lista de bloqueio compartilhada.

Como aqui os três serviços já compartilham o mesmo banco, a sessão persistida sai mais barata e ainda entrega revogação imediata. É exatamente o *trade-off* discutido em aula, e a decisão deve estar justificada no README.

### 5.3 Chaves de API

- A chave **nunca** é armazenada em claro: guarda-se apenas o hash. O segredo é exibido uma única vez, no momento da criação.
- Prefixo visível para identificação na interface, permitindo reconhecer a chave sem revelar o segredo.
- Escopo por chave — por exemplo somente leitura, ou leitura e escrita.
- Revogação imediata, com registro de quando e por quem a chave foi revogada.
- Registro do último uso, para permitir identificar chaves esquecidas e desativá-las.

### 5.4 Isolamento e papéis

- **Isolamento por cliente:** um remetente só enxerga e manipula os próprios pacotes e eventos. Tentar acessar recurso alheio retorna `404`, nunca `403` — não revelar a existência do recurso.
- Pelo menos dois papéis, com capacidades distintas: `remetente`, que despacha e consulta; e `operador`, que ingere eventos de movimentação de qualquer pacote da malha. O papel vale igual pelos dois planos de autenticação.
- **Rota pública legítima:** a consulta de rastreio por código de rastreio, se oferecida, **não exige autenticação** — o destinatário final não é cliente da plataforma. Em compensação ela devolve visão reduzida: sem dados do remetente, sem endereço completo do destinatário, sem valor declarado.
- Rotas públicas e protegidas claramente separadas e marcadas na especificação Open-API.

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
| **1** | MS-A — REST + Open-API | Despacho de pacotes, ingestão de eventos e consulta de linha do tempo persistidos em banco, especificação Open-API completa e Swagger UI navegável |
| **2** | Autenticação | BetterAuth funcionando, rotas protegidas, isolamento por remetente demonstrável |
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

> Preencher durante o desenvolvimento. O RFP exige que o serviço suba **com um comando,
> a partir deste README, em máquina limpa**.

```bash
cp .env.example .env      # variáveis de ambiente
docker compose up -d      # aplicação + PostgreSQL
npx prisma migrate deploy # migrations
npm run seed              # massa de teste
```

| Item | Onde |
|---|---|
| Swagger UI | `http://localhost:PORTA/docs` |
| Especificação Open-API | `openapi.yaml` (a versionar) |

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
