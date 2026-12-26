export const pacoteTypeDefs = `#graphql
  type Unidade {
    id: ID!
    codigo: String!
    nome: String!
    tipo: TipoUnidade!
    municipio: String!
    uf: String!
    latitude: Float!
    longitude: Float!
  }

  type Pacote {
    id: ID!
    codigoRastreio: String!
    estado: EstadoPacote!
    servico: Servico!
    municipioDestino: String!
    ufDestino: String!
    unidadeAtual: Unidade
    despachadoEm: DateTime!
    prazoEntregaEm: DateTime!
    entregueEm: DateTime
    previsaoVigente: Previsao
    historicoPrevisoes: [Previsao!]!
    ultimoEventoEm: DateTime
    "Horas desde o último evento; 0 em estado terminal."
    horasSemSinal: Float!
    tentativas: [Tentativa!]!
    ocorrencias: [Ocorrencia!]!
    eventos(primeiros: Int = 50, cursor: String): EventoConnection!
  }

  type Evento {
    id: ID!
    idOrigem: String
    tipo: TipoEvento!
    unidade: Unidade
    latitude: Float
    longitude: Float
    "Instante do fato, informado pela origem. Ordena a linha do tempo."
    ocorridoEm: DateTime!
    "Instante em que o servidor recebeu. Auditoria."
    recebidoEm: DateTime!
    "Recebido depois de um evento com ocorridoEm posterior."
    foraDeOrdem: Boolean!
    "Recebido com atraso acima do limite configurado."
    suspeito: Boolean!
    "false quando a transição era impossível na posição da linha do tempo."
    aplicado: Boolean!
    origem: String!
    duplicatasRecebidas: Int!
  }

  type Previsao {
    entregaPrevista: DateTime!
    calculadaEm: DateTime!
    motivo: MotivoRecalculo!
    entregaPrevistaAnterior: DateTime
    diferencaHorasVersaoAnterior: Float
    acimaDoLimiar: Boolean!
  }

  type Tentativa {
    id: ID!
    sequencial: Int!
    motivo: MotivoTentativa!
    observacao: String
    tentadaEm: DateTime!
    reagendadaPara: DateTime
  }

  type PacoteAresta { cursor: String!  no: Pacote! }
  type PacoteConnection { arestas: [PacoteAresta!]!  paginaInfo: PaginaInfo!  total: Int! }
  type EventoAresta { cursor: String!  no: Evento! }
  type EventoConnection { arestas: [EventoAresta!]!  paginaInfo: PaginaInfo!  total: Int! }

  extend type Query {
    "Remetente: só os próprios (pacote alheio devolve null). Operador: qualquer pacote da malha."
    pacote(codigoRastreio: String!): Pacote

    "Mesmo isolamento de pacote. semSinalHa: horas sem novo evento."
    pacotes(
      estado: EstadoPacote
      remetenteId: ID
      ufDestino: String
      despachadoDe: DateTime
      despachadoAte: DateTime
      atrasados: Boolean
      semSinalHa: Int
      primeiros: Int = 20
      cursor: String
    ): PacoteConnection!

    "Linha do tempo ordenada por ocorridoEm. Pacote alheio responde NOT_FOUND."
    linhaDoTempo(codigoRastreio: String!, primeiros: Int = 50, cursor: String): EventoConnection!
  }
`;
