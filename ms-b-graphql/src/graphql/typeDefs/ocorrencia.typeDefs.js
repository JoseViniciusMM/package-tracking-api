export const ocorrenciaTypeDefs = `#graphql
  "Anomalia detectada pelo próprio serviço (RFP 8.3): aberta automaticamente, encerrada por novo evento ou manualmente."
  type Ocorrencia {
    id: ID!
    tipo: TipoOcorrencia!
    descricao: String!
    aberta: Boolean!
    estadoPacote: EstadoPacote!
    abertaEm: DateTime!
    "Quando a ocorrência de parado foi promovida a extravio suspeito."
    promovidaEm: DateTime
    encerradaEm: DateTime
    horasSemSinal: Float
    justificativaEncerramento: String
    pacote: Pacote!
  }

  type OcorrenciaAresta { cursor: String!  no: Ocorrencia! }
  type OcorrenciaConnection { arestas: [OcorrenciaAresta!]!  paginaInfo: PaginaInfo!  total: Int! }

  extend type Query {
    "Remetente: só as dos próprios pacotes. Operador: as da malha inteira."
    ocorrencias(tipo: TipoOcorrencia, aberta: Boolean, primeiros: Int = 20, cursor: String): OcorrenciaConnection!
  }

  extend type Mutation {
    "Apenas operador, com chave de escrita. Já encerrada responde CONFLICT."
    encerrarOcorrencia(id: ID!, justificativa: String!): Ocorrencia!
  }
`;
