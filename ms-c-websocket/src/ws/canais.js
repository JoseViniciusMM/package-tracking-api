import { prisma } from '../lib/prisma.js';

// Canais do RFP 7.1. O nome é "<tipo>:<id>".
export const TIPOS_CANAL = ['pacote', 'remetente', 'unidade', 'ocorrencias'];

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** "pacote:WS123BR" → { tipo: 'pacote', id: 'WS123BR' }; nome inválido → null. */
export function lerCanal(nome) {
  if (typeof nome !== 'string') return null;
  const i = nome.indexOf(':');
  const tipo = nome.slice(0, i);
  const id = nome.slice(i + 1).trim();
  if (i < 1 || !id || id.length > 64 || !TIPOS_CANAL.includes(tipo)) return null;
  return { tipo, id };
}

const naoEncontrado = { erro: 'canal_nao_encontrado', mensagem: 'Canal não encontrado.' };

/**
 * Autorização por canal (RFP 7.2). Devolve { canal, tipo, id } com o nome
 * canônico do canal, ou { erro, mensagem }.
 * Recurso alheio responde "não encontrado", nunca "proibido": não revelar que
 * ele existe (mesma regra do 404 do MS-A, RFP 5.4).
 */
export async function autorizarCanal(ator, nome) {
  const lido = lerCanal(nome);
  if (!lido) {
    return { erro: 'canal_invalido', mensagem: `Use um destes formatos: ${TIPOS_CANAL.map((t) => `${t}:{id}`).join(', ')}.` };
  }
  const { tipo, id } = lido;
  const operador = ator.papel === 'operador';

  if (tipo === 'pacote') {
    const pacote = await prisma.pacote.findUnique({ where: { codigoRastreio: id }, select: { remetenteId: true } });
    if (!pacote || (!operador && pacote.remetenteId !== ator.remetenteId)) return naoEncontrado;
    return { canal: `pacote:${id}`, tipo, id };
  }

  // Unidade é painel de centro de triagem: exige papel de operador.
  // Aceita o UUID ou o código da unidade (ex.: unidade:CDD-VHA); o canal canônico usa o UUID.
  if (tipo === 'unidade') {
    if (!operador) return { erro: 'acesso_negado', mensagem: 'O canal de unidade exige o papel operador.' };
    const unidade = await prisma.unidade.findFirst({ where: UUID.test(id) ? { id } : { codigo: id }, select: { id: true } });
    if (!unidade) return naoEncontrado;
    return { canal: `unidade:${unidade.id}`, tipo, id: unidade.id };
  }

  // remetente:{id} e ocorrencias:{remetenteId}: só a própria carteira (o operador vê a malha inteira).
  if (!UUID.test(id)) return naoEncontrado;
  if (!operador && id !== ator.remetenteId) return naoEncontrado;
  if (operador && !(await prisma.remetente.findUnique({ where: { id }, select: { id: true } }))) return naoEncontrado;
  return { canal: `${tipo}:${id}`, tipo, id };
}
