import { test } from 'node:test';
import assert from 'node:assert/strict';
import { alcancavel, reconstruirEstado, transicaoDireta } from '../src/domain/maquinaEstados.js';

let seq = 0;
const ev = (tipo, ocorridoEm, recebidoEm = ocorridoEm) => ({ id: `e${++seq}`, tipo, ocorridoEm: new Date(ocorridoEm), recebidoEm: new Date(recebidoEm) });

test('transições diretas do ciclo de vida', () => {
  assert.ok(transicaoDireta('criado', 'coletado'));
  assert.ok(transicaoDireta('criado', 'cancelado'));
  assert.ok(transicaoDireta('em_transito', 'em_unidade'));
  assert.ok(transicaoDireta('em_unidade', 'em_transito'));
  assert.ok(transicaoDireta('saiu_para_entrega', 'tentativa_frustrada'));
  assert.ok(transicaoDireta('tentativa_frustrada', 'saiu_para_entrega'));
  assert.ok(!transicaoDireta('coletado', 'cancelado'));
});

test('estados terminais não têm saída', () => {
  for (const terminal of ['entregue', 'devolvido', 'cancelado']) {
    for (const alvo of ['coletado', 'em_transito', 'em_unidade', 'saiu_para_entrega', 'entregue']) {
      assert.equal(alcancavel(terminal, alvo), false, `${terminal} -> ${alvo}`);
    }
  }
});

test('progressão com passo intermediário ausente é alcançável', () => {
  // "entregue" chegou antes do "saiu_para_entrega": progressão legítima.
  assert.ok(alcancavel('em_unidade', 'entregue'));
  assert.ok(alcancavel('criado', 'em_unidade'));
});

test('retrocesso não é alcançável', () => {
  assert.equal(alcancavel('em_transito', 'coletado'), false);
  assert.equal(alcancavel('saiu_para_entrega', 'criado'), false);
  assert.equal(alcancavel('criado', 'criado'), false);
});

test('linha do tempo em ordem reconstrói o estado do último evento', () => {
  const r = reconstruirEstado([
    ev('coletado', '2026-10-01T10:00:00Z'),
    ev('saiu_da_unidade', '2026-10-01T11:00:00Z'),
    ev('chegou_em_unidade', '2026-10-01T15:00:00Z'),
  ]);
  assert.equal(r.estado, 'em_unidade');
  assert.deepEqual(r.ignorados, []);
  assert.equal(r.ultimoEventoEm.toISOString(), '2026-10-01T15:00:00.000Z');
});

test('evento fora de ordem não faz o estado retroceder', () => {
  // Recebidos nesta ordem: o "saiu_para_entrega" sincronizou depois do "entregue".
  const recebidos = [
    ev('coletado', '2026-10-01T10:00:00Z'),
    ev('chegou_em_unidade', '2026-10-01T15:00:00Z'),
    ev('entregue', '2026-10-02T12:00:00Z', '2026-10-02T12:01:00Z'),
    ev('saiu_para_entrega', '2026-10-02T08:00:00Z', '2026-10-02T15:00:00Z'),
  ];
  const r = reconstruirEstado(recebidos);
  assert.equal(r.estado, 'entregue');
  assert.equal(r.eventoVigente.tipo, 'entregue');
  assert.deepEqual(r.ignorados, []);
});

test('a ordem de chegada não altera o resultado', () => {
  const eventos = [
    ev('coletado', '2026-10-01T10:00:00Z'),
    ev('saiu_da_unidade', '2026-10-01T11:00:00Z'),
    ev('chegou_em_unidade', '2026-10-01T15:00:00Z'),
    ev('saiu_para_entrega', '2026-10-02T08:00:00Z'),
    ev('entregue', '2026-10-02T12:00:00Z'),
  ];
  const embaralhado = [eventos[4], eventos[1], eventos[3], eventos[0], eventos[2]];
  assert.equal(reconstruirEstado(embaralhado).estado, reconstruirEstado(eventos).estado);
});

test('transição impossível na posição é ignorada e reportada', () => {
  const coletaTardia = ev('coletado', '2026-10-03T00:00:00Z');
  const r = reconstruirEstado([
    ev('coletado', '2026-10-01T10:00:00Z'),
    ev('entregue', '2026-10-02T12:00:00Z'),
    coletaTardia,
  ]);
  assert.equal(r.estado, 'entregue');
  assert.deepEqual(r.ignorados, [coletaTardia.id]);
});

test('ciclo de reagendamento: tentativa frustrada volta a sair para entrega', () => {
  const r = reconstruirEstado([
    ev('coletado', '2026-10-01T10:00:00Z'),
    ev('chegou_em_unidade', '2026-10-01T15:00:00Z'),
    ev('saiu_para_entrega', '2026-10-02T08:00:00Z'),
    ev('tentativa_frustrada', '2026-10-02T10:00:00Z'),
    ev('saiu_para_entrega', '2026-10-03T08:00:00Z'),
    ev('entregue', '2026-10-03T10:00:00Z'),
  ]);
  assert.equal(r.estado, 'entregue');
});
