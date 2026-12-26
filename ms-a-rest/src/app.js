import express from 'express';
import cors from 'cors';
import { toNodeHandler } from 'better-auth/node';
import { env } from './config/env.js';
import { auth } from './lib/auth.js';
import { routes } from './routes/index.js';
import { docsRouter } from './routes/docs.routes.js';
import { notFound } from './middlewares/notFound.js';
import { errorHandler } from './middlewares/errorHandler.js';

export const app = express();

app.disable('x-powered-by');
app.use(cors({ origin: env.CORS_ORIGIN, credentials: true }));

// O BetterAuth lê o corpo cru da requisição, por isso vem antes do express.json().
app.all('/api/auth/*splat', toNodeHandler(auth));

app.use(express.json({ limit: '1mb' }));

app.use(docsRouter);
app.use(routes);

app.use(notFound);
app.use(errorHandler);
