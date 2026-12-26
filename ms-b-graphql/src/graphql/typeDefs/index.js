import { baseTypeDefs } from './base.typeDefs.js';
import { pacoteTypeDefs } from './pacote.typeDefs.js';
import { ocorrenciaTypeDefs } from './ocorrencia.typeDefs.js';
import { indicadoresTypeDefs } from './indicadores.typeDefs.js';

// base declara Query/Mutation; os demais estendem. O Apollo funde a lista.
export const typeDefs = [baseTypeDefs, pacoteTypeDefs, ocorrenciaTypeDefs, indicadoresTypeDefs];
