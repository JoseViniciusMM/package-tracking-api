import { Router } from 'express';

export const healthRouter = Router();

// Verificação de vida usada pelo Docker Compose e para conferir se a API subiu.
healthRouter.get('/', (req, res) => {
  res.json({
    status: 'ok',
    servico: 'ms-a-rest',
    uptimeSegundos: Math.round(process.uptime()),
    // Todo instante sai em UTC com fuso explícito (RFP 8.5).
    agora: new Date().toISOString(),
  });
});
