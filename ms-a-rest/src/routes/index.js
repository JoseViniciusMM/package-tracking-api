import { Router } from 'express';
import { healthRouter } from './health.routes.js';
import { pacotesRouter } from './pacotes.routes.js';
import { pacotesController } from '../controllers/pacotes.controller.js';
import { chavesController, remetentesController, rotasController } from '../controllers/gestao.controller.js';
import { autenticar, exigirPapel } from '../middlewares/autenticar.js';
import { validar } from '../middlewares/validar.js';
import { codigoRastreioParams, idParams, paginacaoQuery } from '../schemas/comum.schema.js';
import { criarRemetenteSchema } from '../schemas/remetentes.schema.js';
import { criarChaveSchema } from '../schemas/chaves.schema.js';
import { loteSchema } from '../schemas/eventos.schema.js';

export const routes = Router();

routes.use('/health', healthRouter);

const v1 = Router();
routes.use('/v1', v1);

// Pública: rastreio do destinatário final, sem autenticação.
v1.get('/rastreio/:codigo', validar({ params: codigoRastreioParams }), pacotesController.rastreioPublico);

// Gestão: somente sessão BetterAuth.
const sessao = autenticar({ planos: ['sessao'] });

v1.post('/remetentes', sessao, validar({ body: criarRemetenteSchema }), remetentesController.cadastrar);
v1.get('/remetentes/eu', autenticar(), remetentesController.eu);

v1.post('/chaves', sessao, validar({ body: criarChaveSchema }), chavesController.criar);
v1.get('/chaves', sessao, validar({ query: paginacaoQuery }), chavesController.listar);
v1.delete('/chaves/:id', sessao, validar({ params: idParams }), chavesController.revogar);

// Consumo: sessão ou chave de API.
v1.use('/pacotes', pacotesRouter);
v1.post('/eventos/lote', autenticar(), exigirPapel('operador'), validar({ body: loteSchema }), pacotesController.ingerirLote);
v1.get('/rotas/:id', autenticar(), validar({ params: idParams }), rotasController.detalhar);
