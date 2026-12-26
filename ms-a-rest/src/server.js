import { app } from './app.js';
import { env } from './config/env.js';

const server = app.listen(env.PORT, () => {
  console.log(`ms-a-rest ouvindo em http://localhost:${env.PORT} (${env.NODE_ENV})`);
});

// Encerramento limpo: o Docker envia SIGTERM ao parar o container.
for (const sinal of ['SIGINT', 'SIGTERM']) {
  process.on(sinal, () => {
    server.close(() => process.exit(0));
  });
}
