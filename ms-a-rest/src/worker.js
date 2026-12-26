import { env } from './config/env.js';
import { prisma } from './lib/prisma.js';
import { varrer } from './jobs/varredura.js';
import { consolidar } from './jobs/consolidacao.js';

// Processo separado da API: as varreduras não disputam o event loop das
// requisições. Todo o estado vive no banco, então reiniciar não perde nada.

let encerrando = false;

function agendar(nome, intervaloMs, tarefa) {
  let rodando = false;
  const executar = async () => {
    if (rodando || encerrando) return; // não empilha execuções lentas
    rodando = true;
    const inicio = Date.now();
    try {
      const r = await tarefa();
      console.log(`[worker] ${nome} ok em ${Date.now() - inicio}ms`, JSON.stringify(r));
    } catch (err) {
      console.error(`[worker] ${nome} falhou`, err);
    } finally {
      rodando = false;
    }
  };
  executar();
  return setInterval(executar, intervaloMs);
}

const timers = [
  agendar('varredura', env.VARREDURA_INTERVALO_SEGUNDOS * 1000, () => varrer()),
  agendar('consolidacao', env.CONSOLIDACAO_INTERVALO_MINUTOS * 60_000, () => consolidar({ purgar: true })),
];

console.log(
  `[worker] varredura a cada ${env.VARREDURA_INTERVALO_SEGUNDOS}s, consolidação a cada ${env.CONSOLIDACAO_INTERVALO_MINUTOS}min`,
);

for (const sinal of ['SIGINT', 'SIGTERM']) {
  process.on(sinal, async () => {
    encerrando = true;
    timers.forEach(clearInterval);
    await prisma.$disconnect();
    process.exit(0);
  });
}
