import { GraphQLError, GraphQLScalarType, Kind } from 'graphql';
import {
  EstadoPacote,
  MotivoRecalculo,
  MotivoTentativa,
  Servico,
  TipoEvento,
  TipoOcorrencia,
  TipoUnidade,
} from '@prisma/client';

const paraData = (valor) => {
  const data = new Date(valor);
  if (typeof valor !== 'string' || Number.isNaN(data.getTime())) {
    throw new GraphQLError('DateTime deve ser ISO 8601, ex.: 2026-09-15T14:32:07.412Z', { extensions: { code: 'BAD_USER_INPUT' } });
  }
  return data;
};

/** O Prisma devolve Date; a serialização para ISO 8601 fica num lugar só. */
const DateTime = new GraphQLScalarType({
  name: 'DateTime',
  description: 'Data/hora em ISO 8601.',
  serialize: (valor) => (valor instanceof Date ? valor.toISOString() : valor),
  parseValue: paraData,
  parseLiteral: (ast) => paraData(ast.kind === Kind.STRING ? ast.value : null),
});

// O banco guarda os enums em minúsculas ("em_transito") e o GraphQL expõe em
// maiúsculas (EM_TRANSITO). Este mapa vale na saída e nos argumentos.
const enumDoPrisma = (valores) => Object.fromEntries(Object.values(valores).map((v) => [v.toUpperCase(), v]));

export const baseResolvers = {
  DateTime,
  EstadoPacote: enumDoPrisma(EstadoPacote),
  TipoEvento: enumDoPrisma(TipoEvento),
  TipoOcorrencia: enumDoPrisma(TipoOcorrencia),
  MotivoRecalculo: enumDoPrisma(MotivoRecalculo),
  MotivoTentativa: enumDoPrisma(MotivoTentativa),
  TipoUnidade: enumDoPrisma(TipoUnidade),
  Servico: enumDoPrisma(Servico),

  Query: {
    saude: () => 'ok',
  },
  Mutation: {
    _vazio: () => null,
  },
};
