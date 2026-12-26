import { ocorrenciasService } from '../../services/ocorrencias.service.js';
import { encerrarOcorrenciaSchema, listarOcorrenciasSchema } from '../../schemas/ocorrencias.schema.js';
import { semNulos } from '../semNulos.js';

export const ocorrenciaResolvers = {
  Query: {
    ocorrencias: (_parent, args, context) => {
      const usuario = context.exigirAutenticado();
      return ocorrenciasService.listar(usuario, listarOcorrenciasSchema.parse(semNulos(args)));
    },
  },

  Mutation: {
    encerrarOcorrencia: (_parent, args, context) => {
      context.exigirPapel('operador');
      const usuario = context.exigirEscrita();
      return ocorrenciasService.encerrar(usuario, encerrarOcorrenciaSchema.parse(args));
    },
  },

  Ocorrencia: {
    aberta: (ocorrencia) => ocorrencia.encerradaEm == null,
    pacote: (ocorrencia, _args, { loaders }) => loaders.pacote.load(ocorrencia.pacoteId),
  },
};
