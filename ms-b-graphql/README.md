# WS-10 · MS-B — GraphQL + Webhooks

Microserviço **MS-B** do projeto **WS-10 — API de Rastreamento de Encomendas**.
Web Services · 4º semestre · CST em Análise e Desenvolvimento de Sistemas · IFRO Campus Vilhena · 2026/2.

| | |
|---|---|
| **RFP de referência** | [WS-10 — API de Rastreamento de Encomendas](docs/RFP.md) |
| **Microserviço** | MS-B — GraphQL + Webhooks |
| **Tecnologias** | GraphQL · Webhooks assinados · Prisma |
| **Eixo do projeto** | Estado efêmero / temporal |
| **Repositórios do projeto** | [`ms-a-rest`](../ms-a-rest) · `ms-b-graphql` (este) · [`ms-c-websocket`](../ms-c-websocket) |

> **Documento de referência**
>
> O RFP completo está versionado neste repositório em [`docs/RFP.md`](docs/RFP.md).
> Ele descreve **o que** o serviço deve fazer, não **como** implementar — as decisões de projeto
> são responsabilidade de quem desenvolve e fazem parte da avaliação.

---

## Responsabilidade deste repositório

Consulta flexível da linha do tempo, desempenho por rota e SLA; notificação de sistemas externos a cada mudança relevante de estado.

---

## MS-B — GraphQL e Webhooks

Serviço de consulta e integração. O GraphQL existe aqui porque as perguntas feitas ao histórico logístico são variadas e combinam filtros — pacotes atrasados de um remetente numa faixa de datas, desempenho por trecho de rota, tempo médio entre coleta e entrega por região — exatamente o caso em que REST exigiria dezenas de endpoints ou devolveria dados demais.

### 6.1 Schema GraphQL mínimo

```
type Query {
  pacote(codigoRastreio: String!): Pacote
  pacotes(
    estado: EstadoPacote
    remetenteId: ID
    ufDestino: String
    despachadoDe: DateTime
    despachadoAte: DateTime
    atrasados: Boolean
    semSinalHa: Int          # horas sem novo evento
    primeiros: Int = 20
    cursor: String
  ): PacoteConnection!

  linhaDoTempo(codigoRastreio: String!, primeiros: Int = 50, cursor: String): EventoConnection!
  desempenhoRota(rotaId: ID!, de: DateTime, ate: DateTime): DesempenhoRota!
  sla(remetenteId: ID, de: DateTime, ate: DateTime): IndicadoresSLA!
  ocorrencias(tipo: TipoOcorrencia, aberta: Boolean, primeiros: Int = 20, cursor: String): OcorrenciaConnection!
  webhooks: [Webhook!]!
}

type Mutation {
  registrarWebhook(url: String!, eventos: [EventoTipo!]!): Webhook!
  removerWebhook(id: ID!): Boolean!
  reenviarEntrega(entregaId: ID!): EntregaWebhook!
  encerrarOcorrencia(id: ID!, justificativa: String!): Ocorrencia!
}

type Pacote {
  id: ID!
  codigoRastreio: String!
  estado: EstadoPacote!
  unidadeAtual: Unidade
  despachadoEm: DateTime!
  entregueEm: DateTime
  previsaoVigente: Previsao
  historicoPrevisoes: [Previsao!]!
  ultimoEventoEm: DateTime
  horasSemSinal: Float!
  tentativas: [Tentativa!]!
  ocorrencias: [Ocorrencia!]!
  eventos(primeiros: Int = 50, cursor: String): EventoConnection!
}

type Evento {
  id: ID!
  tipo: TipoEvento!
  unidade: Unidade
  latitude: Float
  longitude: Float
  ocorridoEm: DateTime!
  recebidoEm: DateTime!
  foraDeOrdem: Boolean!     # recebido depois de um evento posterior
  origem: String!
}

type Previsao {
  entregaPrevista: DateTime!
  calculadaEm: DateTime!
  motivo: MotivoRecalculo!
  diferencaHorasVersaoAnterior: Float
}

type DesempenhoRota {
  rota: Rota!
  trechos: [DesempenhoTrecho!]!
  tempoMedioTotalHoras: Float!
  desvioPadraoHoras: Float!
  pacotesAnalisados: Int!
}

type IndicadoresSLA {
  totalPacotes: Int!
  entreguesNoPrazo: Int!
  entreguesComAtraso: Int!
  emTransitoAtrasados: Int!
  percentualNoPrazo: Float!
  tempoMedioColetaEntregaHoras: Float!
  porUF: [ContagemUF!]!
}

type PacoteConnection {
  arestas: [PacoteAresta!]!
  paginaInfo: PaginaInfo!
  total: Int!
}

type PacoteAresta { cursor: String!  no: Pacote! }
type PaginaInfo { temProxima: Boolean!  cursorFinal: String }

enum EstadoPacote { CRIADO COLETADO EM_TRANSITO EM_UNIDADE SAIU_PARA_ENTREGA ENTREGUE
                    TENTATIVA_FRUSTRADA DEVOLVIDO EXTRAVIADO CANCELADO }
enum TipoOcorrencia { PARADO ATRASO_RELEVANTE EXTRAVIO_SUSPEITO ROTA_DIVERGENTE EVENTO_INCONSISTENTE }
enum MotivoRecalculo { NOVO_EVENTO ATRASO_TRECHO TENTATIVA_FRUSTRADA REDIRECIONAMENTO OCORRENCIA_ABERTA }
```

- Resolvers acessando o banco via Prisma.
- Paginação por cursor em toda coleção — não devolver a linha do tempo inteira de um pacote com milhares de eventos.
- Agregações de SLA e desempenho de rota calculadas no banco, não carregando os eventos em memória para somar em JavaScript.
- Tratamento de erro no padrão do GraphQL, sem vazar stack trace.

### 6.2 Eventos de webhook

| Evento | Disparado quando |
|---|---|
| `pacote.saiu_para_entrega` | O pacote foi carregado no veículo de última milha — momento em que o destinatário precisa ser avisado |
| `pacote.entregue` | A entrega foi confirmada, com recebedor e instante de ocorrência |
| `pacote.tentativa_frustrada` | Uma tentativa de entrega falhou, com o motivo e a nova data prevista |
| `pacote.previsao_alterada` | O recálculo moveu a previsão além do limiar configurado pelo remetente |
| `pacote.parado` | O pacote passou do tempo máximo sem novo evento para o estado em que se encontra |
| `pacote.extraviado` | A ausência de sinal ultrapassou o limite crítico e a ocorrência de extravio foi aberta |

#### Requisitos de entrega do webhook

- **Assinatura do payload:** header `X-Signature` com HMAC do corpo, para o receptor validar a origem.
- **Tentativas de entrega:** em caso de falha, repetir a entrega até três vezes em sequência, com espera curta e fixa entre elas. Esgotadas as tentativas, a entrega é marcada como falha e fica disponível para reenvio manual pela mutation `reenviarEntrega`. Registrar cada tentativa.
- **Histórico de entregas:** guardar código de resposta, corpo e duração de cada tentativa, consultável via GraphQL.
- **Ordem e idempotência no receptor:** o payload carrega `ocorridoEm` e um identificador estável do evento, para que o receptor consiga descartar reentregas e reordenar por conta própria.
- **Endpoint receptor de demonstração:** uma rota própria que recebe o webhook e registra o recebimento, para permitir a demonstração ponta a ponta sem depender de terceiros.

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
| **3** | MS-B — GraphQL | Consultas de pacote, linha do tempo, SLA e desempenho de rota com filtros e paginação por cursor |
| **4** | MS-B — Webhooks | Disparo assinado, tentativas de entrega e reenvio manual, histórico e endpoint receptor de demonstração |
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
| Playground GraphQL | `http://localhost:PORTA/graphql` |
| Receptor de webhook de demonstração | a documentar |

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
