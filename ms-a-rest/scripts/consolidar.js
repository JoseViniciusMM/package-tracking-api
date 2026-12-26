#!/usr/bin/env node
// Execução avulsa (fora do worker). Rodar de novo não duplica nada.
//   npm run consolidar
//   npm run consolidar -- --varredura   roda também a detecção de ausência de sinal
//   npm run consolidar -- --purgar      apaga eventos de pacotes encerrados além da retenção

import { prisma } from '../src/lib/prisma.js';
import { consolidar } from '../src/jobs/consolidacao.js';
import { varrer } from '../src/jobs/varredura.js';

try {
  if (process.argv.includes('--varredura')) console.log('Varredura:', await varrer());
  console.log('Consolidação:', await consolidar({ purgar: process.argv.includes('--purgar') }));
} finally {
  await prisma.$disconnect();
}
