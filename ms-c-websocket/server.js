import { criarServidor } from './src/servidor.js';
import { iniciarTransmissao } from './src/ws/transmissao.js';
import { env } from './src/config/env.js';
import { prisma } from './src/lib/prisma.js';

const server = criarServidor();
const pararTransmissao = iniciarTransmissao(server.publicar);

server.listen(env.PORT, () => {
  console.log(`ms-c-websocket: ws://localhost:${env.PORT}/ws · saúde em http://localhost:${env.PORT}/health (${env.NODE_ENV})`);
});

// Encerramento limpo: o Docker envia SIGTERM ao parar o container.
for (const sinal of ['SIGINT', 'SIGTERM']) {
  process.on(sinal, () => {
    pararTransmissao();
    server.close(async () => {
      await prisma.$disconnect();
      process.exit(0);
    });
  });
}
