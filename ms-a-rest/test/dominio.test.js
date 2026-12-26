import { test } from 'node:test';
import assert from 'node:assert/strict';
import { codigoValido, digitoVerificador, gerarCodigoRastreio } from '../src/domain/codigoRastreio.js';
import { calcularEntregaPrevista, FOLGAS } from '../src/domain/previsao.js';

const HORA = 3_600_000;

test('dígito verificador S10', () => {
  // Exemplo da especificação UPU S10: RR 47312482 9 BR
  assert.equal(digitoVerificador('47312482'), 9);
});

test('código com dígito errado é inválido', () => {
  assert.equal(codigoValido('RR473124820BR'), false);
});

test('código gerado é válido', () => {
  for (let i = 0; i < 200; i++) {
    const c = gerarCodigoRastreio();
    assert.match(c, /^WS\d{9}BR$/);
    assert.ok(codigoValido(c), c);
  }
});

const trechos = [
  { id: 't1', unidadeOrigemId: 'A', unidadeDestinoId: 'B', tempoMedioHoras: 3 },
  { id: 't2', unidadeOrigemId: 'B', unidadeDestinoId: 'C', tempoMedioHoras: 8 },
  { id: 't3', unidadeOrigemId: 'C', unidadeDestinoId: 'D', tempoMedioHoras: 7 },
];
const base = new Date('2026-10-01T00:00:00Z');
const agora = base;

test('previsão no despacho soma todos os trechos e as folgas', () => {
  const p = calcularEntregaPrevista({
    pacote: { estado: 'criado', despachadoEm: base, prazoEntregaEm: base },
    trechos,
    agora,
  });
  assert.equal((p - base) / HORA, FOLGAS.coletaHoras + 18 + FOLGAS.ultimaMilhaHoras);
});

test('em unidade intermediária conta só os trechos restantes', () => {
  const p = calcularEntregaPrevista({
    pacote: { estado: 'em_unidade', unidadeAtualId: 'C', ultimoEventoEm: base, despachadoEm: base },
    trechos,
    agora,
  });
  assert.equal((p - base) / HORA, 7 + FOLGAS.ultimaMilhaHoras);
});

test('tempo observado substitui o planejado com amostra suficiente', () => {
  const observados = new Map([['t3', { pacotes: 10, tempoMedioHoras: 10 }]]);
  const p = calcularEntregaPrevista({
    pacote: { estado: 'em_unidade', unidadeAtualId: 'C', ultimoEventoEm: base, despachadoEm: base },
    trechos,
    observados,
    agora,
  });
  assert.equal((p - base) / HORA, 10 + FOLGAS.ultimaMilhaHoras);
});

test('tentativa frustrada usa a data reagendada', () => {
  const reagendadaPara = new Date('2026-10-05T12:00:00Z');
  const p = calcularEntregaPrevista({ pacote: { estado: 'tentativa_frustrada', ultimoEventoEm: base }, trechos, reagendadaPara, agora });
  assert.equal(p.toISOString(), reagendadaPara.toISOString());
});

test('estado terminal não tem previsão', () => {
  assert.equal(calcularEntregaPrevista({ pacote: { estado: 'entregue' }, trechos, agora }), null);
});

test('previsão de pacote atrasado nunca fica no passado', () => {
  const muitoDepois = new Date(base.getTime() + 100 * HORA);
  const p = calcularEntregaPrevista({
    pacote: { estado: 'em_unidade', unidadeAtualId: 'C', ultimoEventoEm: base, despachadoEm: base },
    trechos,
    agora: muitoDepois,
  });
  assert.ok(p > muitoDepois);
});
