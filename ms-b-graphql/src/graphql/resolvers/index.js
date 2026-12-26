import { baseResolvers } from './base.resolvers.js';
import { pacoteResolvers } from './pacote.resolvers.js';
import { ocorrenciaResolvers } from './ocorrencia.resolvers.js';
import { indicadoresResolvers } from './indicadores.resolvers.js';

export const resolvers = [baseResolvers, pacoteResolvers, ocorrenciaResolvers, indicadoresResolvers];
