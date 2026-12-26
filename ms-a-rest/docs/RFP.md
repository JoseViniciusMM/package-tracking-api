# RFP WS-10 — API de Rastreamento de Encomendas

Rastreamento logístico de encomendas · Produto SaaS técnico composto por três microserviços

> Documento de referência do projeto **WS-10** — Web Services 2026/2 · IFRO Campus Vilhena.
> Convertido do RFP original em HTML; em caso de divergência, vale o documento entregue em aula.

---

> **Sobre este documento**
>
> Este RFP descreve **o que** o serviço deve fazer, não **como** implementar. As decisões de projeto — modelagem, organização de camadas, bibliotecas auxiliares — são responsabilidade de quem desenvolve e fazem parte da avaliação.

## 1. Contexto e problema

Uma encomenda que sai de um centro de distribuição em Cuiabá e chega a um destinatário em Vilhena passa por dezenas de mãos: coleta, triagem, transferência entre filiais, carregamento em rota, tentativa de entrega, eventual devolução. Cada uma dessas etapas gera um **evento de movimentação** emitido por um dispositivo diferente — coletor do motorista, esteira do centro de triagem, aplicativo do entregador. O transportador precisa consolidar tudo isso em uma linha do tempo única e confiável, e o cliente final precisa saber uma única coisa: onde está e quando chega.

A dificuldade central é que **o tempo trai o sistema**. O coletor do entregador ficou sem sinal na estrada e só sincronizou três horas depois, então o evento "saiu para entrega" chega ao servidor *depois* do evento "entregue". A esteira do centro de triagem reenviou o mesmo lote duas vezes por causa de um timeout, e o pacote agora tem dois registros idênticos de "chegou à unidade". Um caminhão quebrou e um pacote está há dois dias sem nenhum evento novo — ninguém emitiu um sinal de "parado", a ausência de sinal *é* o problema, e o sistema precisa perceber sozinho.

Some-se a isso a previsão de entrega, que não é um campo estático: ela é recalculada a cada evento relevante e precisa refletir atrasos sem oscilar de forma absurda. E o histórico cresce sem parar — milhões de eventos por mês, dos quais quase ninguém consulta os de seis meses atrás em detalhe, mas todos precisam continuar existindo de forma agregada para relatório de desempenho por rota.

## 2. Objetivo do serviço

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

## 3. Arquitetura

A solução é composta por **três microserviços independentes**, cada um responsável por uma fatia do produto e por um conjunto de tecnologias da ementa. Eles compartilham o domínio, mas sobem, são testados e são avaliados separadamente.

| Serviço | Tecnologias | Responsabilidade |
|---|---|---|
| **MS-A** | REST Open-API BetterAuth | Porta de entrada: cadastro de remetentes e pacotes, ingestão de eventos de movimentação, consulta do estado atual. Documentado em Swagger. |
| **MS-B** | GraphQL Webhooks | Consulta flexível da linha do tempo, desempenho por rota e SLA; notificação de sistemas externos a cada mudança relevante de estado. |
| **MS-C** | WebSocket | Transmite posição, mudança de estado e recálculo de previsão em tempo real para quem acompanha um pacote ou uma carteira. |

## 4. MS-A — API REST documentada em Open-API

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

## 5. Autenticação e autorização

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

## 6. MS-B — GraphQL e Webhooks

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

## 7. MS-C — WebSocket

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

## 8. Requisitos não-funcionais

> **Eixo deste projeto: estado efêmero e temporal**
>
> É aqui que este RFP deixa de ser um CRUD. O sistema não controla quando os eventos chegam, apenas quando eles aconteceram. Os pontos abaixo têm peso na avaliação.

### 8.1 Eventos fora de ordem

- Todo evento carrega dois instantes distintos e obrigatórios: **quando ocorreu** (informado pela origem) e **quando foi recebido** (carimbado pelo servidor). A linha do tempo é ordenada pelo primeiro; a auditoria usa o segundo.
- Um evento cujo instante de ocorrência é anterior ao do último evento conhecido **é aceito** e inserido na posição correta — nunca rejeitado por ser "antigo".
- A chegada de um evento atrasado **não retrocede** o estado vigente do pacote. Um "saiu para entrega" que chega depois de um "entregue" entra na linha do tempo, mas o pacote continua entregue.
- O estado vigente é recalculado a partir da linha do tempo completa após cada ingestão, e não incrementado cegamente a partir do último evento recebido.
- Evento com instante de ocorrência no futuro, além de uma tolerância declarada de relógio, é rejeitado com `422`.
- Eventos com mais de um limite configurável de atraso na chegada são aceitos, mas marcados e contabilizados como suspeitos, ficando visíveis na consulta de ocorrências.

### 8.2 Duplicação e idempotência

- A origem envia um identificador estável do evento; o mesmo identificador reenviado **não** cria um segundo registro.
- Na ausência desse identificador, a deduplicação usa uma chave natural declarada — pacote, tipo, unidade e instante de ocorrência — garantida por restrição de unicidade no banco, não apenas por consulta prévia na aplicação.
- Reingestão do mesmo lote é segura: repetir a chamada não altera a linha do tempo nem redispara webhooks.
- O relatório de ingestão em lote informa explicitamente quantos itens foram aceitos, quantos eram duplicados e quantos foram rejeitados, com o motivo de cada rejeição.

### 8.3 Janelas de tempo e ausência de sinal

- Cada estado do pacote tem um **tempo máximo esperado sem novo evento**, configurável por serviço contratado. Ultrapassado o limite, o serviço abre automaticamente uma ocorrência de pacote parado e dispara `pacote.parado`.
- A detecção de ausência de sinal é feita por varredura periódica, não por reação a um evento — porque o evento que deveria disparar a detecção é exatamente o que não chegou.
- Um segundo limite, mais longo, promove a ocorrência a extravio suspeito e dispara `pacote.extraviado`.
- A chegada de um evento novo encerra automaticamente a ocorrência de parado, registrando por quanto tempo o pacote ficou sem sinal.
- Ocorrências não se duplicam: um pacote parado há três dias tem uma ocorrência aberta, não uma por varredura.

### 8.4 Previsão de entrega recalculada

- A previsão é derivada da rota planejada e do tempo médio observado por trecho, não um campo estático informado no despacho.
- É recalculada a cada evento relevante, a cada tentativa frustrada, a cada redirecionamento e a cada ocorrência aberta.
- Cada recálculo preserva a versão anterior, o instante do cálculo e o motivo da mudança — o histórico de previsões é consultável.
- Recálculo que move a previsão além de um limiar configurado dispara `pacote.previsao_alterada`; variações abaixo do limiar são registradas mas não notificam, para evitar avalanche de avisos irrelevantes.

### 8.5 TTL, retenção e agregação de histórico

- Estado de curta duração — posição atual do veículo, previsão em cache, contadores de janela — tem prazo de validade explícito e é reconstruível a partir dos eventos persistidos. Reinício da aplicação não perde a verdade: ela vive no banco, não em memória.
- Pacote entregue ou devolvido entra em estado terminal e sai das varreduras periódicas, para que o custo da detecção não cresça com a base histórica inteira.
- Eventos detalhados têm prazo de retenção declarado; após o prazo, são consolidados em agregados por rota, trecho, período e remetente, que permanecem consultáveis via GraphQL.
- A consolidação é idempotente e reexecutável, e nunca roda dentro do ciclo de uma requisição HTTP.
- Todas as listagens são paginadas por cursor — não existe endpoint que devolva a linha do tempo inteira de uma carteira.
- Todo instante persistido e transmitido é gravado em UTC com fuso explícito; a conversão para horário local é responsabilidade do consumidor.

## 9. Modelo de dados mínimo

Entidades que o schema Prisma deve contemplar. Nomes e campos adicionais ficam a critério de quem desenvolve.

| Entidade | Campos essenciais |
|---|---|
| **User** | Gerenciado pelo BetterAuth (users, sessions, accounts, verifications) |
| **Remetente** | id, usuário responsável, razão social, documento, limiar de notificação de previsão, prazos acordados por serviço |
| **Pacote** | id, código de rastreio, remetente, destinatário, endereço de destino, peso, dimensões, serviço, estado vigente, unidade atual, rota, despachado em, entregue em, último evento em |
| **Evento** | id, pacote, identificador de origem (único), tipo, unidade, latitude, longitude, ocorrido em, recebido em, fora de ordem, origem emissora |
| **Unidade** | id, nome, tipo (coleta, triagem, distribuição), município, UF, coordenada |
| **Rota** | id, unidade de origem, unidade de destino, trechos ordenados, tempo médio por trecho |
| **Previsao** | id, pacote, entrega prevista, calculada em, motivo do recálculo, previsão anterior |
| **Tentativa** | id, pacote, sequencial, motivo da frustração, tentada em, reagendada para |
| **Ocorrencia** | id, pacote, tipo, aberta em, encerrada em, horas sem sinal acumuladas, justificativa de encerramento |
| **AgregadoTrecho** | rota, trecho, período, pacotes analisados, tempo médio, desvio padrão, percentual no prazo |
| **ChaveApi** | id, dono, hash da chave, prefixo visível, escopo, ativa, último uso em, criada em, revogada em |
| **Webhook** | id, dono, URL, eventos assinados, segredo, ativo |
| **EntregaWebhook** | id, webhook, evento, tentativa, código de resposta, corpo, duração, entregue em |

> **Identificadores**
>
Toda chave primária e toda chave estrangeira usam **UUID**, nunca inteiro sequencial. Identificador previsível permite que um cliente descubra recursos alheios apenas incrementando o número na URL — e o isolamento por cliente exigido na seção 5 passa a depender só da checagem de permissão, sem defesa em profundidade.

```
id String @id @default(uuid()) @db.Uuid
```

As tabelas geradas pelo BetterAuth seguem o padrão da própria biblioteca e não precisam ser alteradas.

## 10. Stack obrigatória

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

## 11. Marcos de entrega

Alinhados ao Plano de Curso. Cada marco é verificado ao final do tópico correspondente.

| Etapa | Marco | O que deve estar funcionando |
|---|---|---|
| **1** | MS-A — REST + Open-API | Despacho de pacotes, ingestão de eventos e consulta de linha do tempo persistidos em banco, especificação Open-API completa e Swagger UI navegável |
| **2** | Autenticação | BetterAuth funcionando, rotas protegidas, isolamento por remetente demonstrável |
| **3** | MS-B — GraphQL | Consultas de pacote, linha do tempo, SLA e desempenho de rota com filtros e paginação por cursor |
| **4** | MS-B — Webhooks | Disparo assinado, tentativas de entrega e reenvio manual, histórico e endpoint receptor de demonstração |
| **5** | MS-C — WebSocket | Rastreamento ao vivo com autorização por canal, reconexão com recuperação de estado e cliente de demonstração |
| **6** | Integração | Os três serviços operando juntos, com demonstração de evento fora de ordem, duplicata e detecção de pacote parado |
| **7** | Apresentação | Demonstração funcional ponta a ponta |

## 12. Critérios de avaliação

| Critério | Peso | O que é observado |
|---|---|---|
| API REST e especificação Open-API | 20 | Aderência aos princípios REST, códigos de status corretos, especificação completa e coerente com a implementação |
| Persistência e modelagem | 15 | Schema Prisma bem modelado, migrations versionadas, integridade referencial, tratamento de erros do banco |
| Autenticação e autorização | 15 | BetterAuth corretamente integrado, isolamento por remetente sem brechas |
| GraphQL | 15 | Schema bem tipado, resolvers eficientes, paginação, tratamento de erro |
| Webhooks | 10 | Assinatura, reentrega, histórico e demonstração ponta a ponta |
| WebSockets | 10 | Autorização no handshake, canais, reconexão, cliente de demonstração |
| **Eixo do projeto** — temporal | 10 | Eventos fora de ordem tratados corretamente, deduplicação garantida no banco, janelas de tempo, detecção de ausência de sinal, previsão recalculada com histórico, TTL e agregação |
| Qualidade e organização | 5 | Separação em camadas, legibilidade, histórico de commits, README que permite subir o projeto |

## 13. Regras gerais

> **Independência entre projetos**
>
> Cada serviço é avaliado **isoladamente**. Toda entrada externa precisa ser demonstrável pelo Swagger, por `curl` ou por massa de teste própria. Integração com o projeto de colega, se houver, é **bônus opcional** e jamais pode ser pré-requisito da apresentação.

- Trabalho **individual**. Discussão entre colegas é bem-vinda; código compartilhado, não.
- Repositório Git com histórico distribuído ao longo do semestre. Commit único na véspera é penalizado.
- Uso de assistentes de IA é permitido, mas o aluno precisa **explicar qualquer trecho** do próprio código quando questionado na apresentação.
- Bibliotecas de terceiros são livres para a tarefa-fim (cálculo de distância, manipulação de datas e fusos, geração de código de rastreio). O que não pode é terceirizar a arquitetura do serviço.
- O simulador de emissão de eventos — capaz de gerar eventos fora de ordem e duplicados sob demanda — é parte da entrega, porque sem ele o eixo do projeto não é demonstrável.
- O serviço deve subir com um comando, a partir do README, em máquina limpa.

## 14. Entregáveis

1. **Repositório Git** com os três microserviços e histórico de commits.
2. **Especificação Open-API** versionada no repositório e servida via Swagger UI.
3. **Docker Compose** que sobe aplicação e banco.
4. **README** com instruções de instalação, variáveis de ambiente, comandos de migration e seed.
5. **Massa de teste** (seed) com pacotes em todos os estados, rotas, unidades e linhas do tempo contendo eventos fora de ordem e duplicados.
6. **Apresentação** com demonstração funcional ponta a ponta.
