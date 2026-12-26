import { test } from 'node:test';
import assert from 'node:assert/strict';
import WebSocket from 'ws';

// O env é validado na importação; o banco não é acessado nestes testes.
process.env.DATABASE_URL ??= 'postgresql://teste:teste@localhost:1/teste';
process.env.BETTER_AUTH_SECRET ??= 'segredo-de-teste-com-mais-de-32-caracteres';

const { lerCanal } = await import('../src/ws/canais.js');
const { criarServidor } = await import('../src/servidor.js');

test('lerCanal aceita os quatro tipos e recusa nomes inválidos', () => {
  assert.deepEqual(lerCanal('pacote:WS123456789BR'), { tipo: 'pacote', id: 'WS123456789BR' });
  assert.deepEqual(lerCanal('unidade:CDD-VHA'), { tipo: 'unidade', id: 'CDD-VHA' });
  assert.equal(lerCanal('ocorrencias:'), null);
  assert.equal(lerCanal('sala:1'), null);
  assert.equal(lerCanal('pacote'), null);
  assert.equal(lerCanal(42), null);
});

test('handshake sem credencial é recusado com 401 antes do upgrade', async () => {
  const http = criarServidor();
  await new Promise((ok) => http.listen(0, ok));
  const { port } = http.address();

  const status = await new Promise((ok) => {
    const ws = new WebSocket(`ws://localhost:${port}/ws`);
    ws.on('unexpected-response', (_req, res) => ok(res.statusCode));
    ws.on('open', () => ok('abriu'));
    ws.on('error', () => {});
  });

  await new Promise((ok) => http.close(ok));
  assert.equal(status, 401);
});
