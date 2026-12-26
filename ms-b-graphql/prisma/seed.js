// Massa de teste do MS-A (RFP 14.5).
//   npm run seed                apaga tudo e recria
//   npm run seed -- --se-vazio  só popula se o banco estiver vazio
//
// Os eventos passam pelos mesmos services da API, com o relógio deslocado para
// o passado: o seed exercita o caminho real de ingestão.

import { prisma } from '../src/lib/prisma.js';
import { auth } from '../src/lib/auth.js';
import { despachar, cancelar, registrarTentativa, redirecionar } from '../src/services/pacotes.service.js';
import { registrarEvento } from '../src/services/eventos.service.js';
import { criarChave } from '../src/services/chaves.service.js';
import { varrer } from '../src/jobs/varredura.js';
import { consolidar } from '../src/jobs/consolidacao.js';

const HORA = 3_600_000;
const MIN = 60_000;
const agora = new Date();
const haHoras = (h) => new Date(agora.getTime() - h * HORA);

const UNIDADES = [
  ['COL-CGB', 'Agência de Coleta Cuiabá', 'coleta', 'Cuiabá', 'MT', -15.6014, -56.0979],
  ['CTE-CGB', 'Centro de Triagem Cuiabá', 'triagem', 'Cuiabá', 'MT', -15.6467, -56.1322],
  ['CDD-CGB', 'CDD Cuiabá', 'distribuicao', 'Cuiabá', 'MT', -15.5989, -56.0949],
  ['CTE-PLA', 'Centro de Triagem Pontes e Lacerda', 'triagem', 'Pontes e Lacerda', 'MT', -15.2261, -59.3353],
  ['COL-VHA', 'Agência de Coleta Vilhena', 'coleta', 'Vilhena', 'RO', -12.73, -60.13],
  ['CDD-VHA', 'CDD Vilhena', 'distribuicao', 'Vilhena', 'RO', -12.7406, -60.1458],
  ['CDD-JPR', 'CDD Ji-Paraná', 'distribuicao', 'Ji-Paraná', 'RO', -10.8853, -61.9517],
  ['CTE-PVH', 'Centro de Triagem Porto Velho', 'triagem', 'Porto Velho', 'RO', -8.7612, -63.9004],
  ['CDD-PVH', 'CDD Porto Velho', 'distribuicao', 'Porto Velho', 'RO', -8.7619, -63.9039],
];

// [código, unidades em ordem, horas planejadas por trecho]
const ROTAS = [
  ['R-CGB-VHA', ['COL-CGB', 'CTE-CGB', 'CTE-PLA', 'CDD-VHA'], [3, 8, 7]],
  ['R-CGB-JPR', ['COL-CGB', 'CTE-CGB', 'CTE-PLA', 'CDD-JPR'], [3, 8, 11]],
  ['R-CGB-PVH', ['COL-CGB', 'CTE-CGB', 'CTE-PLA', 'CTE-PVH', 'CDD-PVH'], [3, 8, 14, 2]],
  ['R-VHA-CGB', ['COL-VHA', 'CTE-PLA', 'CTE-CGB', 'CDD-CGB'], [7, 8, 2]],
];

// [horas até "parado", horas até "extravio_suspeito"] no serviço padrão; expresso usa metade.
const JANELAS_PADRAO = {
  criado: [48, 120],
  coletado: [24, 72],
  em_transito: [36, 96],
  em_unidade: [24, 72],
  saiu_para_entrega: [12, 48],
  tentativa_frustrada: [48, 120],
};

const ENDERECOS = {
  VHA: { logradouro: 'Av. Major Amarante', numero: '1500', bairro: 'Centro', municipio: 'Vilhena', uf: 'RO', cep: '76980000' },
  JPR: { logradouro: 'Av. Brasil', numero: '820', bairro: 'Centro', municipio: 'Ji-Paraná', uf: 'RO', cep: '76900000' },
  PVH: { logradouro: 'Av. Sete de Setembro', numero: '300', bairro: 'Centro', municipio: 'Porto Velho', uf: 'RO', cep: '76801000' },
};

const VHA = ['COL-CGB', 'CTE-CGB', 'CTE-PLA', 'CDD-VHA'];
const HORAS_VHA = [3, 8, 7];

async function limpar() {
  await prisma.$executeRawUnsafe(`
    TRUNCATE entrega_webhook, webhook, chave_api, agregado_trecho, janela_sinal,
             ocorrencia, tentativa, previsao, evento, pacote, trecho, rota, unidade,
             remetente, verification, account, session, "user" CASCADE`);
}

async function criarMalha() {
  await prisma.unidade.createMany({
    data: UNIDADES.map(([codigo, nome, tipo, municipio, uf, latitude, longitude]) => ({
      codigo, nome, tipo, municipio, uf, latitude, longitude,
    })),
  });
  const porCodigo = Object.fromEntries((await prisma.unidade.findMany()).map((u) => [u.codigo, u]));

  for (const [codigo, unidades, horas] of ROTAS) {
    await prisma.rota.create({
      data: {
        codigo,
        unidadeOrigemId: porCodigo[unidades[0]].id,
        unidadeDestinoId: porCodigo[unidades.at(-1)].id,
        trechos: {
          create: horas.map((h, i) => ({
            ordem: i + 1,
            unidadeOrigemId: porCodigo[unidades[i]].id,
            unidadeDestinoId: porCodigo[unidades[i + 1]].id,
            tempoMedioHoras: h,
          })),
        },
      },
    });
  }

  await prisma.janelaSinal.createMany({
    data: Object.entries(JANELAS_PADRAO).flatMap(([estado, [parado, extravio]]) => [
      { servico: 'padrao', estado, horasParado: parado, horasExtravio: extravio },
      { servico: 'expresso', estado, horasParado: parado / 2, horasExtravio: extravio / 2 },
    ]),
  });
}

// Pelo BetterAuth, para a senha ter o hash da biblioteca. O papel de operador
// não pode ser escolhido no cadastro, então é atribuído depois.
async function criarUsuario(nome, email, senha, papel) {
  const { user } = await auth.api.signUpEmail({ body: { name: nome, email, password: senha } });
  if (papel !== 'remetente') await prisma.user.update({ where: { id: user.id }, data: { role: papel } });
  return user;
}

async function criarAtores() {
  const operador = await criarUsuario('Operador da Malha', 'operador@ws10.dev', 'operador123', 'operador');
  const u1 = await criarUsuario('Loja Exemplo', 'loja@ws10.dev', 'loja12345', 'remetente');
  const u2 = await criarUsuario('Outra Loja', 'outra@ws10.dev', 'outra12345', 'remetente');

  const r1 = await prisma.remetente.create({
    data: {
      userId: u1.id, razaoSocial: 'Loja Exemplo LTDA', documento: '12345678000190',
      limiarNotificacaoHoras: 4, prazosPorServico: { padrao: 120, expresso: 48 },
    },
  });
  const r2 = await prisma.remetente.create({
    data: {
      userId: u2.id, razaoSocial: 'Outra Loja ME', documento: '98765432000110',
      limiarNotificacaoHoras: 6, prazosPorServico: { padrao: 96, expresso: 36 },
    },
  });

  const atores = {
    operador: { userId: operador.id, papel: 'operador', remetenteId: null },
    loja: { userId: u1.id, papel: 'remetente', remetenteId: r1.id },
    outra: { userId: u2.id, papel: 'remetente', remetenteId: r2.id },
  };
  const chaves = {
    operador: await criarChave(atores.operador, { nome: 'coletor-seed', escopo: 'leitura_escrita' }),
    loja: await criarChave(atores.loja, { nome: 'erp-seed', escopo: 'leitura_escrita' }),
    lojaLeitura: await criarChave(atores.loja, { nome: 'painel-somente-leitura', escopo: 'leitura' }),
    outra: await criarChave(atores.outra, { nome: 'erp-outra-seed', escopo: 'leitura_escrita' }),
  };
  return { atores, chaves };
}

let seq = 0;
async function novoPacote(ator, { origem = 'COL-CGB', destino = 'VHA', servico = 'padrao', despachadoHaHoras = 0 } = {}) {
  seq++;
  const p = await despachar(
    ator,
    {
      unidadeOrigem: origem,
      servico,
      destinatario: { nome: `Destinatário ${seq}` },
      endereco: ENDERECOS[destino],
      pesoGramas: 500 + seq * 37,
      dimensoes: { alturaCm: 10, larguraCm: 20, comprimentoCm: 30 },
      valorDeclarado: 100 + seq,
    },
    { agora: haHoras(despachadoHaHoras) },
  );
  return p.codigoRastreio;
}

// Jornada completa pela rota; "h" é quantas horas atrás cada passo ocorreu.
function jornada(unidades, horasTrechos, inicioHaHoras, { fatorAtraso = 1 } = {}) {
  let t = inicioHaHoras;
  const passos = [{ tipo: 'coletado', unidade: unidades[0], h: t }];
  t -= 1;
  horasTrechos.forEach((dur, i) => {
    passos.push({ tipo: 'saiu_da_unidade', unidade: unidades[i], h: t });
    t -= dur * fatorAtraso;
    passos.push({ tipo: 'chegou_em_unidade', unidade: unidades[i + 1], h: t });
    t -= 1.5;
  });
  const ultima = unidades.at(-1);
  passos.push({ tipo: 'saiu_para_entrega', unidade: ultima, h: t });
  passos.push({ tipo: 'entregue', unidade: ultima, h: t - 3, recebedor: 'Próprio destinatário' });
  return passos;
}

const recebidoApos = (ocorridoEm, ms) => {
  const r = new Date(ocorridoEm.getTime() + ms);
  return r < agora ? r : agora;
};

// Envia na ordem da lista, que pode diferir da ordem de ocorrência.
// atrasoChegadaH simula o coletor que ficou sem sinal e sincronizou depois.
async function enviar(ator, codigo, passos, { origem = 'seed' } = {}) {
  for (const [i, p] of passos.entries()) {
    const ocorridoEm = haHoras(p.h);
    await registrarEvento(
      ator,
      codigo,
      {
        idOrigem: p.idOrigem ?? `${codigo}-${p.tipo}-${p.unidade}-${i}`,
        tipo: p.tipo,
        unidade: p.unidade,
        ocorridoEm: ocorridoEm.toISOString(),
        origem: p.origem ?? origem,
        recebedor: p.recebedor,
      },
      { recebidoEm: recebidoApos(ocorridoEm, (p.atrasoChegadaH ?? 0) * HORA + 2 * MIN) },
    );
  }
}

function tentar(ator, codigo, dados) {
  return registrarTentativa(ator, codigo, dados, { recebidoEm: recebidoApos(new Date(dados.tentadaEm), 2 * MIN) });
}

async function criarPacotes({ operador: op, loja, outra }) {
  const resumo = [];
  const marcar = (codigo, cenario) => resumo.push({ codigo, cenario });

  marcar(await novoPacote(loja), 'criado (aguardando coleta)');

  const cancel = await novoPacote(loja, { despachadoHaHoras: 1 });
  await cancelar(loja, cancel);
  marcar(cancel, 'cancelado antes da coleta');

  const col = await novoPacote(loja, { despachadoHaHoras: 3 });
  await enviar(op, col, jornada(VHA, HORAS_VHA, 2).slice(0, 1));
  marcar(col, 'coletado');

  const tr = await novoPacote(loja, { despachadoHaHoras: 12 });
  await enviar(op, tr, jornada(VHA, HORAS_VHA, 10).slice(0, 4));
  marcar(tr, 'em_transito (CTE-CGB → CTE-PLA)');

  const un = await novoPacote(loja, { despachadoHaHoras: 20 });
  await enviar(op, un, jornada(VHA, HORAS_VHA, 18).slice(0, 5));
  marcar(un, 'em_unidade (CTE-PLA)');

  const spe = await novoPacote(loja, { despachadoHaHoras: 30 });
  await enviar(op, spe, jornada(VHA, HORAS_VHA, 28.5).slice(0, 8));
  marcar(spe, 'saiu_para_entrega');

  // O "saiu_para_entrega" sincroniza depois do "entregue"; o estado continua entregue.
  const foo = await novoPacote(loja, { despachadoHaHoras: 40 });
  const jFoo = jornada(VHA, HORAS_VHA, 38);
  const [saiuEntrega, entregue] = jFoo.slice(-2);
  await enviar(op, foo, [...jFoo.slice(0, -2), entregue, { ...saiuEntrega, atrasoChegadaH: 3.5 }]);
  marcar(foo, 'entregue, com "saiu_para_entrega" fora de ordem');

  // A esteira reenvia o lote (mesmo idOrigem) e outro coletor manda o mesmo fato (chave natural).
  const dup = await novoPacote(loja, { despachadoHaHoras: 50 });
  const jDup = jornada(VHA, HORAS_VHA, 48).map((p, i) => ({ ...p, idOrigem: `esteira-${dup}-${i}` }));
  await enviar(op, dup, jDup);
  await enviar(op, dup, jDup.slice(2, 5));
  await enviar(op, dup, [{ ...jDup[4], idOrigem: `outro-coletor-${dup}` }], { origem: 'coletor-reserva' });
  marcar(dup, 'entregue, com eventos duplicados (duplicatasRecebidas > 0)');

  const tf = await novoPacote(loja, { despachadoHaHoras: 34 });
  await enviar(op, tf, jornada(VHA, HORAS_VHA, 32).slice(0, 8));
  await tentar(op, tf, {
    unidade: 'CDD-VHA',
    motivo: 'destinatario_ausente',
    observacao: 'Ninguém atendeu; aviso deixado na porta',
    tentadaEm: haHoras(2).toISOString(),
    reagendadaPara: new Date(agora.getTime() + 20 * HORA),
    origem: 'app-entregador',
  });
  marcar(tf, 'tentativa_frustrada (reagendada)');

  const dev = await novoPacote(loja, { despachadoHaHoras: 90 });
  const jDev = jornada(VHA, HORAS_VHA, 88).slice(0, 8);
  await enviar(op, dev, jDev);
  const h0 = jDev.at(-1).h;
  await tentar(op, dev, { unidade: 'CDD-VHA', motivo: 'endereco_nao_localizado', tentadaEm: haHoras(h0 - 2).toISOString(), origem: 'app-entregador' });
  await enviar(op, dev, [{ tipo: 'saiu_para_entrega', unidade: 'CDD-VHA', h: h0 - 24 }]);
  await tentar(op, dev, { unidade: 'CDD-VHA', motivo: 'endereco_nao_localizado', tentadaEm: haHoras(h0 - 27).toISOString(), origem: 'app-entregador' });
  await enviar(op, dev, [{ tipo: 'devolvido_ao_remetente', unidade: 'CDD-VHA', h: h0 - 30 }]);
  marcar(dev, 'devolvido ao remetente após duas tentativas');

  const ext = await novoPacote(loja, { despachadoHaHoras: 60 });
  await enviar(op, ext, [...jornada(VHA, HORAS_VHA, 58).slice(0, 4), { tipo: 'extraviado', unidade: 'CTE-CGB', h: 40 }]);
  marcar(ext, 'extraviado');

  // Em trânsito sem sinal há ~44h (janela 36h): a varredura abre "parado".
  const par = await novoPacote(loja, { despachadoHaHoras: 52 });
  await enviar(op, par, jornada(VHA, HORAS_VHA, 50).slice(0, 4));
  marcar(par, 'parado: sem sinal há ~2 dias (varredura abre ocorrência)');

  // Em unidade sem sinal há ~5 dias (limite de extravio 72h).
  const exs = await novoPacote(loja, { despachadoHaHoras: 125 });
  await enviar(op, exs, jornada(VHA, HORAS_VHA, 123).slice(0, 3));
  marcar(exs, 'extravio suspeito: sem sinal há ~5 dias');

  // Evento sincronizado 10h depois de ocorrer (limite 6h).
  const sus = await novoPacote(loja, { despachadoHaHoras: 16 });
  const jSus = jornada(VHA, HORAS_VHA, 14).slice(0, 3);
  jSus[2] = { ...jSus[2], atrasoChegadaH: 10 };
  await enviar(op, sus, jSus);
  marcar(sus, 'evento com chegada suspeita (atraso > limite)');

  const red = await novoPacote(loja, { despachadoHaHoras: 22 });
  await enviar(op, red, jornada(VHA, HORAS_VHA, 20).slice(0, 5));
  await redirecionar(loja, red, { endereco: ENDERECOS.JPR, motivo: 'Cliente mudou de endereço' });
  marcar(red, 'redirecionado de Vilhena para Ji-Paraná (rota replanejada)');

  const div = await novoPacote(loja, { despachadoHaHoras: 15 });
  await enviar(op, div, [
    ...jornada(VHA, HORAS_VHA, 13).slice(0, 3),
    { tipo: 'saiu_da_unidade', unidade: 'CTE-CGB', h: 8 },
    { tipo: 'chegou_em_unidade', unidade: 'CTE-PVH', h: 2 },
  ]);
  marcar(div, 'rota divergente (passou por CTE-PVH)');

  // Entregas com tempos variados: base dos agregados de R-CGB-VHA.
  for (let i = 0; i < 8; i++) {
    const c = await novoPacote(loja, { despachadoHaHoras: 30 + i * 24 });
    await enviar(op, c, jornada(VHA, HORAS_VHA, 28 + i * 24, { fatorAtraso: 0.85 + (i % 4) * 0.15 }));
  }
  marcar('(8 pacotes)', 'entregues nos últimos dias, base dos agregados de R-CGB-VHA');

  const alheio = await novoPacote(outra, { destino: 'PVH', servico: 'expresso', despachadoHaHoras: 8 });
  await enviar(op, alheio, jornada(['COL-CGB', 'CTE-CGB', 'CTE-PLA', 'CTE-PVH', 'CDD-PVH'], [3, 8, 14, 2], 7).slice(0, 3));
  marcar(alheio, 'pertence à "Outra Loja" (isolamento: 404 para a Loja Exemplo)');

  return resumo;
}

async function main() {
  if (process.argv.includes('--se-vazio') && (await prisma.unidade.count()) > 0) {
    console.log('Seed ignorado: o banco já tem dados.');
    return;
  }

  await limpar();
  await criarMalha();
  const { atores, chaves } = await criarAtores();
  const resumo = await criarPacotes(atores);
  const varredura = await varrer();
  const consolidacao = await consolidar();
  const rotas = await prisma.rota.findMany({ select: { id: true, codigo: true }, orderBy: { codigo: 'asc' } });

  console.log('\n=== Seed concluído ===\n');
  console.log('Usuários (o login é feito no MS-A; no MS-B use as chaves abaixo como Bearer):');
  console.log('  operador@ws10.dev / operador123   (papel operador)');
  console.log('  loja@ws10.dev     / loja12345     (remetente "Loja Exemplo")');
  console.log('  outra@ws10.dev    / outra12345    (remetente "Outra Loja")\n');
  console.log('Chaves de API (exibidas só agora; no banco fica apenas o hash):');
  for (const [nome, c] of Object.entries(chaves)) console.log(`  ${nome.padEnd(12)} ${c.escopo.padEnd(16)} ${c.segredo}`);
  console.log('\nRotas:');
  for (const r of rotas) console.log(`  ${r.codigo.padEnd(10)} ${r.id}`);
  console.log('\nPacotes:');
  for (const r of resumo) console.log(`  ${r.codigo.padEnd(14)} ${r.cenario}`);
  console.log('\nVarredura:', JSON.stringify(varredura));
  console.log('Consolidação:', JSON.stringify(consolidacao));
}

main()
  .catch((err) => {
    console.error(err);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
