import { createServer } from 'node:http';
import { WebSocketServer } from 'ws';
import { resolverAtor } from './services/autenticacao.service.js';
import { autorizarCanal } from './ws/canais.js';
import { recuperar } from './ws/transmissao.js';

const TAMANHO_MAXIMO = 16 * 1024; // bytes por mensagem do cliente
const BATIMENTO_MS = 30_000;
// Intervalo para conferir se a sessão/chave de cada conexão ainda vale (RFP 5.2:
// encerrar a sessão ou revogar a chave derruba as conexões abertas).
const REVALIDAR_MS = 10_000;

export function criarServidor() {
  // ---------- 1) HTTP: só /health (o MS-C não tem rotas de login, RFP 5.2) ----------
  const http = createServer((req, res) => {
    const json = (status, corpo) => {
      res.writeHead(status, { 'content-type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify(corpo));
    };

    if (req.method === 'GET' && req.url === '/health') {
      return json(200, { status: 'ok', servico: 'ms-c-websocket', online: wss.clients.size, agora: agora() });
    }
    json(404, { erro: 'rota não encontrada' });
  });

  // ---------- 2) Handshake autenticado: recusa ANTES do upgrade (RFP 5.2) ----------
  // noServer: quem decide se o upgrade acontece é o nosso código. Sem sessão ou
  // chave válida o cliente recebe um HTTP 401 comum e nunca vira WebSocket.
  const wss = new WebSocketServer({ noServer: true, maxPayload: TAMANHO_MAXIMO });

  http.on('upgrade', async (req, tcp, head) => {
    tcp.on('error', () => tcp.destroy());
    if (new URL(req.url, 'http://local').pathname !== '/ws') return recusar(tcp, 404, 'caminho inválido, use /ws');

    let resolvido;
    try {
      resolvido = await resolverAtor(req);
    } catch {
      return recusar(tcp, 503, 'falha ao validar a credencial');
    }
    if (!resolvido.ator) {
      return recusar(tcp, 401, resolvido.motivo ?? 'envie Authorization: Bearer <chave> ou o cookie de sessão');
    }

    wss.handleUpgrade(req, tcp, head, (socket) => {
      socket.ator = resolvido.ator;
      // Guardadas para revalidar a credencial durante a conexão.
      socket.credenciais = credenciaisDe(req.headers);
      wss.emit('connection', socket);
    });
  });

  // ---------- 3) Salas: canal → conexões inscritas ----------
  // O protocolo WebSocket não tem salas; quem agrupa e repete é o nosso código.
  const salas = new Map();

  function entrar(socket, canal) {
    if (!salas.has(canal)) salas.set(canal, new Set());
    salas.get(canal).add(socket);
    socket.canais.add(canal);
  }

  function sair(socket, canal) {
    salas.get(canal)?.delete(socket);
    if (salas.get(canal)?.size === 0) salas.delete(canal);
    socket.canais.delete(canal);
  }

  /** Envia a mensagem a quem está inscrito no canal. Devolve quantos receberam. */
  function publicar(canal, msg) {
    const inscritos = salas.get(canal);
    if (!inscritos) return 0;
    for (const socket of inscritos) enviar(socket, { canal, ...msg });
    return inscritos.size;
  }

  wss.on('connection', (socket) => {
    socket.canais = new Set();
    socket.vivo = true;
    socket.on('pong', () => { socket.vivo = true; });

    const { papel, remetenteId, via } = socket.ator;
    enviar(socket, {
      tipo: 'boas-vindas',
      papel,
      remetenteId,
      via,
      canais: remetenteId
        ? [`pacote:{codigo}`, `remetente:${remetenteId}`, `ocorrencias:${remetenteId}`]
        : ['pacote:{codigo}', 'remetente:{id}', 'unidade:{id ou código}', 'ocorrencias:{remetenteId}'],
    });

    socket.on('message', async (dados, binario) => {
      if (binario) return enviar(socket, erro('formato_invalido', 'Só aceito texto JSON.'));
      let msg;
      try { msg = JSON.parse(dados.toString()); } catch { /* não é JSON */ }
      if (msg === null || typeof msg !== 'object') {
        return enviar(socket, erro('formato_invalido', 'Envie JSON, ex.: { "tipo": "inscrever", "canal": "pacote:WS000000000BR" }'));
      }

      try {
        switch (msg.tipo) {
          case 'inscrever': {
            const r = await autorizarCanal(socket.ator, msg.canal);
            if (r.erro) return enviar(socket, erro(r.erro, r.mensagem, msg.canal));
            entrar(socket, r.canal);
            enviar(socket, { tipo: 'inscrito', canal: r.canal });
            // Estado consolidado e, com "desde", o que aconteceu durante a queda.
            return await recuperar(r, msg.desde, (m) => enviar(socket, m));
          }

          case 'cancelar': {
            // Aceita o nome canônico ou o mesmo nome usado na inscrição (ex.: unidade:CDD-VHA).
            let canal = msg.canal;
            if (!socket.canais.has(canal)) canal = (await autorizarCanal(socket.ator, msg.canal)).canal;
            if (!socket.canais.has(canal)) return enviar(socket, erro('nao_inscrito', 'Você não está inscrito neste canal.', msg.canal));
            sair(socket, canal);
            return enviar(socket, { tipo: 'cancelado', canal });
          }

          case 'canais':
            return enviar(socket, { tipo: 'canais', canais: [...socket.canais] });

          case 'ping': // da aplicação; o batimento abaixo usa os quadros ping/pong do protocolo
            return enviar(socket, { tipo: 'pong', agora: agora() });

          default:
            return enviar(socket, erro('tipo_desconhecido', 'Tipos aceitos: inscrever, cancelar, canais, ping.'));
        }
      } catch (err) {
        console.error('ms-c: erro ao tratar mensagem', err);
        enviar(socket, erro('erro_interno', 'Não foi possível processar a mensagem.'));
      }
    });

    socket.on('close', () => {
      for (const canal of [...socket.canais]) sair(socket, canal);
    });
    socket.on('error', () => socket.terminate());
  });

  // ---------- 4) Batimento: derruba quem sumiu sem fechar a conexão ----------
  const batimento = setInterval(() => {
    for (const socket of wss.clients) {
      if (!socket.vivo) { socket.terminate(); continue; }
      socket.vivo = false;
      socket.ping();
    }
  }, BATIMENTO_MS);

  // ---------- 5) Revalidação: logout ou chave revogada derruba a conexão ----------
  const revalidacao = setInterval(async () => {
    for (const socket of wss.clients) {
      try {
        const { ator } = await resolverAtor({ headers: socket.credenciais });
        if (!ator) socket.close(4401, 'sessão encerrada ou chave revogada');
      } catch { /* banco indisponível: tenta de novo no próximo ciclo */ }
    }
  }, REVALIDAR_MS);

  http.on('close', () => {
    clearInterval(batimento);
    clearInterval(revalidacao);
    for (const socket of wss.clients) socket.terminate();
  });

  http.publicar = publicar;
  return http;
}

function recusar(tcp, status, mensagem) {
  const corpo = JSON.stringify({ erro: status === 401 ? 'nao_autenticado' : 'handshake_recusado', mensagem });
  const texto = { 401: 'Unauthorized', 404: 'Not Found', 503: 'Service Unavailable' }[status];
  tcp.end(
    `HTTP/1.1 ${status} ${texto}\r\nContent-Type: application/json; charset=utf-8\r\n` +
      `Content-Length: ${Buffer.byteLength(corpo)}\r\nConnection: close\r\n\r\n${corpo}`,
  );
}

function credenciaisDe(headers) {
  const c = {};
  if (headers.authorization) c.authorization = headers.authorization;
  if (headers.cookie) c.cookie = headers.cookie;
  return c;
}

const enviar = (socket, msg) => {
  if (socket.readyState === socket.OPEN) socket.send(JSON.stringify(msg));
};
const erro = (codigo, mensagem, canal) => ({ tipo: 'erro', erro: codigo, mensagem, ...(canal !== undefined && { canal }) });
const agora = () => new Date().toISOString();
