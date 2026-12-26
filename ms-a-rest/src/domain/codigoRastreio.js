import { randomInt } from 'node:crypto';

// Código no formato UPU S10 (o mesmo dos Correios): 2 letras de serviço,
// 8 dígitos de série, 1 dígito verificador e 2 letras do país. Ex.: WS482913077BR.
const PESOS = [8, 6, 4, 2, 3, 5, 9, 7];

export function digitoVerificador(serie) {
  const soma = [...serie].reduce((acc, d, i) => acc + Number(d) * PESOS[i], 0);
  const resto = 11 - (soma % 11);
  if (resto === 10) return 0;
  if (resto === 11) return 5;
  return resto;
}

export function gerarCodigoRastreio(prefixoServico = 'WS', pais = 'BR') {
  const serie = String(randomInt(0, 100_000_000)).padStart(8, '0');
  return `${prefixoServico}${serie}${digitoVerificador(serie)}${pais}`;
}

export function codigoValido(codigo) {
  const m = /^[A-Z]{2}(\d{8})(\d)[A-Z]{2}$/.exec(codigo);
  return Boolean(m) && digitoVerificador(m[1]) === Number(m[2]);
}
