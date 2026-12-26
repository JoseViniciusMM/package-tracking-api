import express from 'express';
import cors from 'cors';
import { env } from './config/env.js';
import { montarGraphQL } from './graphql/server.js';

// O MS-B não expõe rotas de cadastro e login (RFP 5.2): só /health e /graphql.
export async function criarApp() {
  const app = express();
  app.disable('x-powered-by');
  app.use(cors({ origin: env.CORS_ORIGIN, credentials: true }));

  app.get('/health', (req, res) => {
    res.json({ status: 'ok', servico: 'ms-b-graphql', agora: new Date().toISOString() });
  });

  await montarGraphQL(app);

  return app;
}
