#!/usr/bin/env node
// Cliente de demonstração do MS-C (sem front-end, RFP 7.2).
//
//   npm run cliente -- --chave <chave de API> --canal pacote:WS123456789BR [--canal ocorrencias:<id>] [--url ws://localhost:5000/ws]
//   npm run cliente -- --cookie "better-auth.session_token=..." --canal remetente:<id>
//
// Mostra a reconexão com recuperação: guarda o cursor da última mensagem e, se
// a conexão cair, reconecta e se inscreve de novo com "desde" = esse cursor.
// Eventos fora de ordem são reinseridos na linha do tempo local pelo ocorridoEm.
import WebSocket from 'ws';

const args = { canal: [] };
const v = process.argv.slice(2);
for (let i = 0; i < v.length; i += 2) {
  const nome = v[i].replace(/^--/, '');
  if (nome === 'canal') args.canal.push(v[i + 1]);
  else args[nome] = v[i + 1];
}

const URL_WS = args.url ?? 'ws://localhost:5000/ws';
if ((!args.chave && !args.cookie) || !args.canal.length) {
  console.error('Uso: npm run cliente -- --chave <chave> --canal <tipo:id> [--canal ...] [--url ws://localhost:5000/ws]');
  process.exit(1);
}

let ultimoCursor; // instante da última mensagem de dados recebida
const vistos = new Set(); // ids já recebidos: o reenvio da recuperação pode repetir algo ao vivo
const linhaDoTempo = new Map(); // codigoRastreio → eventos ordenados por ocorridoEm
let tentativas = 0;

const hora = (iso) => (iso ? iso.slice(11, 19) : '--:--:--');

function registrarNaLinha(m) {
  const linha = linhaDoTempo.get(m.codigoRastreio) ?? [];
  linha.push(m);
  linha.sort((a, b) => a.ocorridoEm.localeCompare(b.ocorridoEm));
  linhaDoTempo.set(m.codigoRastreio, linha);
  return linha.indexOf(m);
}

function mostrar(m) {
  if (m.tipo === 'erro') return console.log(`  ✗ ${m.erro}: ${m.mensagem}${m.canal ? ` (${m.canal})` : ''}`);
  if (m.tipo === 'boas-vindas') return console.log(`  conectado como ${m.papel} via ${m.via}${m.remetenteId ? ` · remetente ${m.remetenteId}` : ''}`);
  if (m.tipo === 'inscrito') return console.log(`  inscrito em ${m.canal}`);
  if (m.tipo === 'recuperado') return console.log(`  ↺ ${m.canal}: ${m.quantidade} mensagem(ns) recuperada(s) da queda${m.completo ? '' : ' (há mais)'}`);
  if (m.tipo === 'estado') {
    const p = m.pacote;
    return console.log(`  estado de ${p.codigoRastreio}: ${p.estado} em ${p.unidadeAtual?.codigo ?? '—'} · previsão ${p.previsaoVigente?.entregaPrevista ?? '—'} · ocorrências abertas ${p.ocorrenciasAbertas.length}`);
  }
  if (!m.evento) return console.log('  ', JSON.stringify(m));

  const r = m.reenvio ? '↺ ' : '';
  if (m.evento === 'pacote.movimentacao') {
    const pos = registrarNaLinha(m);
    const total = linhaDoTempo.get(m.codigoRastreio).length;
    const marcas = [
      m.foraDeOrdem && `FORA DE ORDEM → reinserido na posição ${pos + 1}/${total} da linha do tempo`,
      m.suspeito && 'SUSPEITO',
      !m.aplicado && 'IGNORADO NO ESTADO',
    ].filter(Boolean).join(' · ');
    console.log(`${r}[${m.canal}] ${m.codigoRastreio} ${m.tipo.padEnd(18)} ocorrido ${hora(m.ocorridoEm)} em ${m.unidade.codigo.padEnd(8)} ${m.estadoAnterior} → ${m.estadoAtual}${marcas ? `  ${marcas}` : ''}`);
    if (m.previsao) console.log(`      previsão ${m.previsao.entregaPrevista} (anterior ${m.previsao.anterior ?? '—'}, ${m.previsao.motivo})`);
  } else if (m.evento.startsWith('ocorrencia.')) {
    const o = m.ocorrencia;
    console.log(`${r}[${m.canal}] ${m.evento} ${o.tipo} · ${m.codigoRastreio} · ${o.descricao}${o.horasSemSinal != null ? ` · ${o.horasSemSinal}h sem sinal` : ''}`);
  } else {
    console.log(`${r}[${m.canal}] ${m.evento} ${m.codigoRastreio} → ${m.previsao.entregaPrevista} (${m.previsao.motivo})`);
  }
}

function conectar() {
  const headers = args.chave ? { authorization: `Bearer ${args.chave}` } : { cookie: args.cookie };
  const ws = new WebSocket(URL_WS, { headers });

  ws.on('unexpected-response', (_req, res) => {
    console.error(`Handshake recusado: HTTP ${res.statusCode}`);
    process.exit(1);
  });

  ws.on('open', () => {
    tentativas = 0;
    console.log(`Conectado a ${URL_WS}${ultimoCursor ? ` · recuperando desde ${ultimoCursor}` : ''}`);
    for (const canal of args.canal) ws.send(JSON.stringify({ tipo: 'inscrever', canal, ...(ultimoCursor && { desde: ultimoCursor }) }));
  });

  ws.on('message', (dados) => {
    const m = JSON.parse(dados.toString());
    if (m.evento) {
      const chave = `${m.evento}:${m.id ?? m.ocorrencia?.id}`;
      if (vistos.has(chave)) return;
      vistos.add(chave);
      if (!ultimoCursor || m.cursor > ultimoCursor) ultimoCursor = m.cursor;
    }
    mostrar(m);
  });

  ws.on('close', (codigo, motivo) => {
    if (codigo === 4401) {
      console.error(`Conexão encerrada pelo servidor: ${motivo}`);
      process.exit(1);
    }
    const espera = Math.min(1000 * 2 ** tentativas++, 10_000);
    console.log(`Conexão caiu (${codigo}). Reconectando em ${espera / 1000}s...`);
    setTimeout(conectar, espera);
  });

  ws.on('error', () => {}); // o "close" vem em seguida e cuida da reconexão
}

conectar();
