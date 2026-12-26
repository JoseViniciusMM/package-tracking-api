#!/usr/bin/env node
// Simulador de emissão de eventos (RFP 13): gera a jornada de um pacote pela
// rota planejada e envia pela API HTTP, como fariam coletores, esteiras e apps.
//
//   npm run simular -- --chave <operador> --remetente <remetente> [--cenario X] [--codigo C] [--destino VHA|JPR|PVH] [--api URL]
//
//   normal         eventos em ordem
//   fora-de-ordem  "entregue" antes de "saiu_para_entrega" e um par do meio invertido
//   duplicado      cada evento duas vezes, mais um reenvio sem idOrigem (chave natural)
//   atrasado       coleta de 8h atrás sincroniza no fim: fora de ordem e suspeita
//   lote           tudo num POST /v1/eventos/lote com duplicata e itens inválidos, reenviado
//   parado         eventos de 40h atrás; a próxima varredura abre "parado"

const HORA = 3_600_000;
const MIN = 60_000;

function argumentos() {
  const args = {};
  const v = process.argv.slice(2);
  for (let i = 0; i < v.length; i++) {
    if (v[i].startsWith('--')) args[v[i].slice(2)] = v[i + 1]?.startsWith('--') || v[i + 1] === undefined ? true : v[++i];
  }
  return args;
}

const args = argumentos();
const API = (args.api ?? 'http://localhost:3000').replace(/\/$/, '');
const cenario = args.cenario ?? 'normal';

if (!args.chave) {
  console.error('Informe --chave <chave de API de um operador>.');
  process.exit(1);
}

async function chamar(metodo, caminho, { chave = args.chave, corpo } = {}) {
  const res = await fetch(`${API}${caminho}`, {
    method: metodo,
    headers: { authorization: `Bearer ${chave}`, ...(corpo && { 'content-type': 'application/json' }) },
    body: corpo ? JSON.stringify(corpo) : undefined,
  });
  return { status: res.status, dados: await res.json().catch(() => null) };
}

const ENDERECOS = {
  VHA: { logradouro: 'Av. Major Amarante', numero: '900', bairro: 'Centro', municipio: 'Vilhena', uf: 'RO', cep: '76980000' },
  JPR: { logradouro: 'Av. Brasil', numero: '820', bairro: 'Centro', municipio: 'Ji-Paraná', uf: 'RO', cep: '76900000' },
  PVH: { logradouro: 'Av. Sete de Setembro', numero: '300', bairro: 'Centro', municipio: 'Porto Velho', uf: 'RO', cep: '76801000' },
};

async function obterPacote() {
  if (args.codigo) return args.codigo;
  if (!args.remetente) {
    console.error('Sem --codigo, informe --remetente <chave de um remetente> para despachar um pacote novo.');
    process.exit(1);
  }
  const { status, dados } = await chamar('POST', '/v1/pacotes', {
    chave: args.remetente,
    corpo: {
      unidadeOrigem: 'COL-CGB',
      servico: 'padrao',
      destinatario: { nome: 'Destinatário Simulado' },
      endereco: ENDERECOS[args.destino ?? 'VHA'],
      pesoGramas: 1000,
      dimensoes: { alturaCm: 10, larguraCm: 15, comprimentoCm: 20 },
    },
  });
  if (status !== 201) throw new Error(`Falha ao despachar (${status}): ${JSON.stringify(dados)}`);
  console.log(`Pacote despachado: ${dados.codigoRastreio}`);
  return dados.codigoRastreio;
}

// Jornada pela rota com instantes espaçados de "passoMs", terminando em "fim".
function montarJornada(codigo, unidades, fim, passoMs) {
  const tipos = [['coletado', unidades[0]]];
  for (let i = 0; i < unidades.length - 1; i++) {
    tipos.push(['saiu_da_unidade', unidades[i]], ['chegou_em_unidade', unidades[i + 1]]);
  }
  tipos.push(['saiu_para_entrega', unidades.at(-1)], ['entregue', unidades.at(-1)]);
  const lote = Date.now().toString(36);
  return tipos.map(([tipo, unidade], i) => ({
    idOrigem: `sim-${codigo}-${lote}-${i}`,
    tipo,
    unidade,
    ocorridoEm: new Date(fim - (tipos.length - 1 - i) * passoMs).toISOString(),
    origem: tipo === 'saiu_para_entrega' || tipo === 'entregue' ? 'app-entregador-sim' : `esteira-${unidade.toLowerCase()}`,
    ...(tipo === 'entregue' && { recebedor: 'Destinatário Simulado' }),
  }));
}

function imprimir(r, ev) {
  const d = r.dados;
  if (r.status >= 400) {
    console.log(`  ${r.status}  ${ev.tipo.padEnd(18)} ${ev.ocorridoEm}  ✗ ${d?.erro}: ${d?.mensagem}`);
    return;
  }
  const e = d.evento;
  const marcas = [d.duplicado && 'DUPLICADO', e.foraDeOrdem && 'FORA DE ORDEM', e.suspeito && 'SUSPEITO', !e.aplicado && 'IGNORADO']
    .filter(Boolean)
    .join(' ');
  console.log(`  ${r.status}  ${e.tipo.padEnd(18)} ocorrido ${e.ocorridoEm}  recebido ${e.recebidoEm}  → ${d.pacote.estado.padEnd(18)} ${marcas}`);
}

async function enviar(codigo, eventos) {
  for (const ev of eventos) {
    imprimir(await chamar('POST', `/v1/pacotes/${codigo}/eventos`, { corpo: ev }), ev);
  }
}

async function main() {
  const codigo = await obterPacote();
  const pacote = await chamar('GET', `/v1/pacotes/${codigo}`);
  if (pacote.status !== 200) throw new Error(`Pacote ${codigo}: ${pacote.status} ${JSON.stringify(pacote.dados)}`);
  if (!pacote.dados.rotaId) throw new Error(`Pacote ${codigo} não tem rota planejada`);
  const rota = await chamar('GET', `/v1/rotas/${pacote.dados.rotaId}`);
  const unidades = [rota.dados.trechos[0].origem.codigo, ...rota.dados.trechos.map((t) => t.destino.codigo)];

  console.log(`Cenário "${cenario}" · pacote ${codigo} · rota ${rota.dados.codigo} (${unidades.join(' → ')})\n`);

  const agora = Date.now();
  const j = montarJornada(codigo, unidades, agora - MIN, 20 * MIN);

  switch (cenario) {
    case 'normal':
      await enviar(codigo, j);
      break;

    case 'fora-de-ordem': {
      const n = j.length;
      const ordem = [...j];
      [ordem[2], ordem[3]] = [ordem[3], ordem[2]];
      [ordem[n - 2], ordem[n - 1]] = [ordem[n - 1], ordem[n - 2]];
      await enviar(codigo, ordem);
      break;
    }

    case 'duplicado':
      for (const ev of j) await enviar(codigo, [ev, ev]);
      console.log('\n  Reenvio sem idOrigem (chave natural pacote + tipo + unidade + ocorridoEm):');
      await enviar(codigo, [{ ...j[2], idOrigem: undefined, origem: 'coletor-reserva' }]);
      break;

    case 'atrasado': {
      const recente = montarJornada(codigo, unidades, agora - MIN, 35 * MIN).slice(1, -2);
      const coleta = { ...j[0], ocorridoEm: new Date(agora - 8 * HORA).toISOString(), origem: 'coletor-motorista-sim' };
      await enviar(codigo, recente);
      console.log('\n  Coletor do motorista volta a ter sinal e sincroniza a coleta de 8h atrás:');
      await enviar(codigo, [coleta]);
      break;
    }

    case 'lote': {
      const itens = j.map((ev) => ({ codigoRastreio: codigo, ...ev }));
      itens.splice(3, 0, { ...itens[2] });
      itens.push({ codigoRastreio: codigo, tipo: 'voou', unidade: 'CDD-VHA', ocorridoEm: 'ontem', origem: 'sim' });
      itens.push({ codigoRastreio: 'WS000000000BR', tipo: 'coletado', unidade: 'COL-CGB', ocorridoEm: new Date(agora).toISOString(), origem: 'sim' });
      const r = await chamar('POST', '/v1/eventos/lote', { corpo: { eventos: itens } });
      console.log(`  ${r.status}  total ${r.dados.total} · aceitos ${r.dados.aceitos} · duplicados ${r.dados.duplicados} · rejeitados ${r.dados.rejeitados}`);
      for (const it of r.dados.resultados) {
        console.log(`    #${String(it.indice).padStart(2)} ${it.status.padEnd(10)} ${it.evento?.tipo ?? ''} ${it.motivo ? `${it.motivo.erro}: ${it.motivo.mensagem}` : `→ ${it.pacote.estado}`}`);
      }
      console.log('\n  Reenviando o mesmo lote (a linha do tempo não pode mudar):');
      const r2 = await chamar('POST', '/v1/eventos/lote', { corpo: { eventos: itens } });
      console.log(`  ${r2.status}  aceitos ${r2.dados.aceitos} · duplicados ${r2.dados.duplicados} · rejeitados ${r2.dados.rejeitados}`);
      break;
    }

    case 'parado': {
      const antiga = montarJornada(codigo, unidades, agora - 38 * HORA, HORA);
      await enviar(codigo, antiga.slice(0, 2));
      console.log(`\n  Rode o worker (ou npm run consolidar -- --varredura) e consulte GET /v1/pacotes/${codigo}/ocorrencias.`);
      break;
    }

    default:
      throw new Error(`Cenário desconhecido: ${cenario}`);
  }

  const final = await chamar('GET', `/v1/pacotes/${codigo}`);
  console.log(`\nEstado final: ${final.dados.estado} · previsão vigente: ${final.dados.previsaoVigente?.entregaPrevista ?? '—'}`);
  console.log(`Linha do tempo: GET ${API}/v1/pacotes/${codigo}/eventos`);
}

main().catch((err) => {
  console.error(err.message);
  process.exit(1);
});
