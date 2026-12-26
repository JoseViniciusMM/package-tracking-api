export const baseTypeDefs = `#graphql
  """Data/hora em ISO 8601, sempre em UTC."""
  scalar DateTime

  enum EstadoPacote { CRIADO COLETADO EM_TRANSITO EM_UNIDADE SAIU_PARA_ENTREGA ENTREGUE TENTATIVA_FRUSTRADA DEVOLVIDO EXTRAVIADO CANCELADO }
  enum TipoEvento { COLETADO SAIU_DA_UNIDADE CHEGOU_EM_UNIDADE SAIU_PARA_ENTREGA ENTREGUE TENTATIVA_FRUSTRADA DEVOLVIDO_AO_REMETENTE EXTRAVIADO }
  enum TipoOcorrencia { PARADO ATRASO_RELEVANTE EXTRAVIO_SUSPEITO ROTA_DIVERGENTE EVENTO_INCONSISTENTE }
  enum MotivoRecalculo { DESPACHO NOVO_EVENTO ATRASO_TRECHO TENTATIVA_FRUSTRADA REDIRECIONAMENTO OCORRENCIA_ABERTA }
  enum MotivoTentativa { DESTINATARIO_AUSENTE ENDERECO_NAO_LOCALIZADO RECUSADO AREA_DE_RISCO OUTRO }
  enum TipoUnidade { COLETA TRIAGEM DISTRIBUICAO }
  enum Servico { PADRAO EXPRESSO }

  """Paginação por cursor (RFP 6.1): cursorFinal é o valor a enviar em "cursor" na próxima página."""
  type PaginaInfo {
    temProxima: Boolean!
    cursorFinal: String
  }

  type Query {
    "Diagnóstico: responde sem autenticação."
    saude: String!
  }

  type Mutation {
    "Reservado: cada domínio estende este tipo com as suas mutations."
    _vazio: Boolean
  }
`;
