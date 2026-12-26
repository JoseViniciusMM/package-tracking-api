#!/usr/bin/env node
// Simulador de emissão de eventos do MS-C (RFP 13). Grava pelo mesmo caminho de
// ingestão do MS-A (services copiados), direto no banco: assim o MS-C é
// demonstrável sozinho, sem o MS-A no ar. Com o MS-A rodando, o simulador dele
// (npm run simular, via HTTP) também aparece aqui, porque o banco é o mesmo.
//
//   npm run simular -- [--cenario normal|fora-de-ordem|duplicado|parado] [--codigo C] [--intervalo ms]
//
//   normal         jornada completa em ordem
//   fora-de-ordem  "entregue" chega antes de "saiu_para_entrega" e um par do meio invertido
//   duplicado      cada evento duas vezes: a duplicata não gera mensagem nova
//   parado         eventos de 38h atrás + varredura: abre ocorrência "parado"
//
// Sem --codigo, despacha um pacote novo para a "Loja Exemplo" do seed.
import { prisma } from '../src/lib/prisma.js';
import { despachar } from '../src/services/pacotes.service.js';
import { registrarEvento } from '../src/services/eventos.service.js';
import { malhaRepository } from '../src/repositories/malha.repository.js';
import { varrer } from '../src/jobs/varredura.js';

const HORA = 3_600_000;
const MIN = 60_000;

const args = {};
const v = process.argv.slice(2);
for (let i = 0; i < v.length; i += 2) args[v[i].replace(/^--/, '')] = v[i + 1];
const cenario = args.cenario ?? 'normal';
const intervalo = Number(args.intervalo ?? 1500);
const pausa = () => new Promise((ok) => setTimeout(ok, intervalo));

async function atores() {
  const op = await prisma.user.findFirst({ where: { role: 'operador' }, orderBy: { createdAt: 'asc' } });
  const loja = await prisma.remetente.findFirst({ where: { user: { email: 'loja@ws10.dev' } } });
  if (!op || !loja) throw new Error('Rode o seed antes (npm run seed): faltam o operador e a Loja Exemplo.');
  return {
    operador: { userId: op.id, papel: 'operador', remetenteId: null },
    loja: { userId: loja.userId, papel: 'remetente', remetenteId: loja.id },
  };
}

async function obterPacote(loja) {
  if (args.codigo) return args.codigo;
  const p = await despachar(loja, {
    unidadeOrigem: 'COL-CGB',
    servico: 'padrao',
    destinatario: { nome: 'Destinatário Simulado' },
    endereco: { logradouro: 'Av. Major Amarante', numero: '900', bairro: 'Centro', municipio: 'Vilhena', uf: 'RO', cep: '76980000' },
    pesoGramas: 1000,
    dimensoes: { alturaCm: 10, larguraCm: 15, comprimentoCm: 20 },
  });
  console.log(`Pacote despachado: ${p.codigoRastreio} (remetente ${loja.remetenteId})`);
  return p.codigoRastreio;
}

// Jornada pela rota com instantes espaçados de "passoMs", terminando em "fim".
function montarJornada(codigo, unidades, fim, passoMs) {
  const tipos = [['coletado', unidades[0]]];
  for (let i = 0; i < unidades.length - 1; i++) tipos.push(['saiu_da_unidade', unidades[i]], ['chegou_em_unidade', unidades[i + 1]]);
  tipos.push(['saiu_para_entrega', unidades.at(-1)], ['entregue', unidades.at(-1)]);
  const lote = Date.now().toString(36);
  return tipos.map(([tipo, unidade], i) => ({
    idOrigem: `sim-c-${codigo}-${lote}-${i}`,
    tipo,
    unidade,
    ocorridoEm: new Date(fim - (tipos.length - 1 - i) * passoMs).toISOString(),
    origem: tipo === 'saiu_para_entrega' || tipo === 'entregue' ? 'app-entregador-sim' : `esteira-${unidade.toLowerCase()}`,
    ...(tipo === 'entregue' && { recebedor: 'Destinatário Simulado' }),
  }));
}

async function enviar(operador, codigo, eventos) {
  for (const ev of eventos) {
    try {
      const r = await registrarEvento(operador, codigo, ev);
      const marcas = [r.duplicado && 'DUPLICADO', r.evento.foraDeOrdem && 'FORA DE ORDEM', !r.evento.aplicado && 'IGNORADO'].filter(Boolean).join(' ');
      console.log(`  ${r.evento.tipo.padEnd(18)} ocorrido ${r.evento.ocorridoEm} → ${r.pacote.estado.padEnd(18)} ${marcas}`);
    } catch (err) {
      console.log(`  ${ev.tipo.padEnd(18)} ✗ ${err.code ?? ''} ${err.message}`);
    }
    await pausa();
  }
}

async function main() {
  const { operador, loja } = await atores();
  const codigo = await obterPacote(loja);
  const pacote = await prisma.pacote.findUnique({ where: { codigoRastreio: codigo } });
  if (!pacote?.rotaId) throw new Error(`Pacote ${codigo} não existe ou não tem rota planejada`);
  const rota = await malhaRepository.buscarRotaComTrechos(pacote.rotaId);
  const unidades = [rota.trechos[0].unidadeOrigem.codigo, ...rota.trechos.map((t) => t.unidadeDestino.codigo)];

  console.log(`Cenário "${cenario}" · ${codigo} · rota ${rota.codigo} (${unidades.join(' → ')})`);
  console.log(`Acompanhe: npm run cliente -- --chave <chave loja> --canal pacote:${codigo}\n`);

  const agora = Date.now();
  const j = montarJornada(codigo, unidades, agora - MIN, 20 * MIN);

  switch (cenario) {
    case 'normal':
      await enviar(operador, codigo, j);
      break;
    case 'fora-de-ordem': {
      const n = j.length;
      [j[2], j[3]] = [j[3], j[2]];
      [j[n - 2], j[n - 1]] = [j[n - 1], j[n - 2]];
      await enviar(operador, codigo, j);
      break;
    }
    case 'duplicado':
      for (const ev of j) await enviar(operador, codigo, [ev, ev]);
      break;
    case 'parado': {
      await enviar(operador, codigo, montarJornada(codigo, unidades, agora - 38 * HORA, HORA).slice(0, 2));
      const r = await varrer();
      console.log(`\n  Varredura de ausência de sinal: ${JSON.stringify(r)}`);
      break;
    }
    default:
      throw new Error(`Cenário desconhecido: ${cenario}`);
  }
}

main()
  .catch((err) => {
    console.error(err.message);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
