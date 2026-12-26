// O resolver não chama o Prisma: confere a autenticação, valida a entrada com
// Zod e delega ao service, onde moram as regras (isolamento, 404).
import { consultasService } from '../../services/consultas.service.js';
import { buscarPacoteSchema, linhaDoTempoSchema, listarPacotesSchema, paginaEventosSchema } from '../../schemas/consultas.schema.js';
import { semNulos } from '../semNulos.js';

export const pacoteResolvers = {
  Query: {
    pacote: (_parent, args, context) => {
      const usuario = context.exigirAutenticado();
      const { codigoRastreio } = buscarPacoteSchema.parse(args);
      return consultasService.buscarPacote(usuario, codigoRastreio);
    },

    pacotes: (_parent, args, context) => {
      const usuario = context.exigirAutenticado();
      return consultasService.listarPacotes(usuario, listarPacotesSchema.parse(semNulos(args)));
    },

    linhaDoTempo: (_parent, args, context) => {
      const usuario = context.exigirAutenticado();
      return consultasService.linhaDoTempo(usuario, linhaDoTempoSchema.parse(semNulos(args)));
    },
  },

  // Resolvers de campo: só executam se a query pedir o campo. Os que tocam
  // outras tabelas passam pelos DataLoaders do contexto.
  Pacote: {
    municipioDestino: (pacote) => pacote.municipio,
    ufDestino: (pacote) => pacote.uf,
    // A consulta de um pacote já traz a unidade atual (include do MS-A); a listagem não.
    unidadeAtual: (pacote, _args, { loaders }) =>
      pacote.unidadeAtual !== undefined ? pacote.unidadeAtual : pacote.unidadeAtualId ? loaders.unidade.load(pacote.unidadeAtualId) : null,
    previsaoVigente: (pacote, _args, { loaders }) => loaders.previsaoVigente.load(pacote.id),
    historicoPrevisoes: (pacote, _args, { loaders }) => loaders.historicoPrevisoes.load(pacote.id),
    tentativas: (pacote, _args, { loaders }) => loaders.tentativas.load(pacote.id),
    ocorrencias: (pacote, _args, { loaders }) => loaders.ocorrencias.load(pacote.id),
    horasSemSinal: (pacote) => consultasService.horasSemSinal(pacote),
    eventos: (pacote, args) => consultasService.eventosDoPacote(pacote.id, paginaEventosSchema.parse(semNulos(args))),
  },

  Evento: {
    unidade: (evento, _args, { loaders }) => loaders.unidade.load(evento.unidadeId),
  },
};
