import { criarApp } from './src/app.js';
import { env } from './src/config/env.js';
import { prisma } from './src/lib/prisma.js';

const app = await criarApp();

const server = app.listen(env.PORT, () => {
  console.log(`ms-b-graphql: GraphQL em http://localhost:${env.PORT}/graphql (${env.NODE_ENV})`);
});

// Encerramento limpo: o Docker envia SIGTERM ao parar o container.
for (const sinal of ['SIGINT', 'SIGTERM']) {
  process.on(sinal, () => server.close(async () => {
    await prisma.$disconnect();
    process.exit(0);
  }));
}
