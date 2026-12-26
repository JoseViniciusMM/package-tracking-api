import { Router } from 'express';
import { z } from 'zod';
import { pacotesController as c } from '../controllers/pacotes.controller.js';
import { autenticar, exigirPapel, exigirRemetente } from '../middlewares/autenticar.js';
import { validar } from '../middlewares/validar.js';
import { codigoRastreioParams, paginacaoQuery } from '../schemas/comum.schema.js';
import { despacharPacoteSchema, listarPacotesQuery, redirecionarSchema, tentativaSchema } from '../schemas/pacotes.schema.js';
import { eventoSchema } from '../schemas/eventos.schema.js';

export const pacotesRouter = Router();

pacotesRouter.use(autenticar());

const comCodigo = { params: codigoRastreioParams };
const remetente = [exigirPapel('remetente'), exigirRemetente];
const operador = exigirPapel('operador');

pacotesRouter.post('/', ...remetente, validar({ body: despacharPacoteSchema }), c.despachar);
pacotesRouter.get('/', validar({ query: listarPacotesQuery }), c.listar);
pacotesRouter.get('/:codigo', validar(comCodigo), c.consultar);
pacotesRouter.delete('/:codigo', ...remetente, validar(comCodigo), c.cancelar);

pacotesRouter.get('/:codigo/eventos', validar({ ...comCodigo, query: paginacaoQuery.extend({ limite: z.coerce.number().int().min(1).max(200).default(50) }) }), c.linhaDoTempo);
pacotesRouter.post('/:codigo/eventos', operador, validar({ ...comCodigo, body: eventoSchema }), c.ingerirEvento);

pacotesRouter.get('/:codigo/previsao', validar({ ...comCodigo, query: paginacaoQuery }), c.previsao);
pacotesRouter.post('/:codigo/tentativas', operador, validar({ ...comCodigo, body: tentativaSchema }), c.registrarTentativa);
pacotesRouter.patch('/:codigo/destino', ...remetente, validar({ ...comCodigo, body: redirecionarSchema }), c.redirecionar);

pacotesRouter.get(
  '/:codigo/ocorrencias',
  validar({
    ...comCodigo,
    query: paginacaoQuery.extend({
      aberta: z.enum(['true', 'false']).transform((v) => v === 'true').optional(),
      tipo: z.enum(['parado', 'atraso_relevante', 'extravio_suspeito', 'rota_divergente', 'evento_inconsistente']).optional(),
    }),
  }),
  c.ocorrencias,
);
