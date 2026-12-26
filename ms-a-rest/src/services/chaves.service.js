import { createHash, randomBytes } from 'node:crypto';
import { naoEncontrado } from '../lib/erros.js';
import { codificarCursor, decodificarCursor } from '../lib/cursor.js';
import { chavesRepository } from '../repositories/chaves.repository.js';

// Formato: ws10_<prefixo 8 hex>_<segredo 43 base64url>. O prefixo identifica a
// chave na interface; o segredo só aparece na resposta da criação.
//
// O hash é SHA-256 e não bcrypt: a chave tem 256 bits aleatórios, então não
// existe dicionário para atacar, e o hash rápido permite buscar a chave por
// igualdade num índice único a cada requisição.
export function hashChave(chave) {
  return createHash('sha256').update(chave).digest('hex');
}

function gerarChave() {
  const prefixo = `ws10_${randomBytes(4).toString('hex')}`;
  return { prefixo, chave: `${prefixo}_${randomBytes(32).toString('base64url')}` };
}

const view = (c) => ({
  id: c.id,
  nome: c.nome,
  prefixo: c.prefixo,
  escopo: c.escopo,
  ativa: c.ativa,
  ultimoUsoEm: c.ultimoUsoEm?.toISOString() ?? null,
  criadaEm: c.criadaEm.toISOString(),
  revogadaEm: c.revogadaEm?.toISOString() ?? null,
  revogadaPorId: c.revogadaPorId,
});

export async function criarChave(ator, { nome, escopo }) {
  const { prefixo, chave } = gerarChave();
  const criada = await chavesRepository.criar({ userId: ator.userId, nome, escopo, prefixo, hash: hashChave(chave) });
  return { ...view(criada), segredo: chave };
}

export async function listarChaves(ator, { limite, cursor }) {
  const itens = await chavesRepository.listarDoDono(ator.userId, { limite, cursorId: decodificarCursor(cursor) });
  const temProxima = itens.length > limite;
  const pagina = itens.slice(0, limite);
  return {
    dados: pagina.map(view),
    paginaInfo: { temProxima, cursorFinal: pagina.length ? codificarCursor(pagina.at(-1).id) : null },
  };
}

// Chave de outro dono responde 404, como se não existisse.
export async function revogarChave(ator, id) {
  const chave = await chavesRepository.buscarDoDono(id, ator.userId);
  if (!chave) throw naoEncontrado('Chave não encontrada');
  if (!chave.ativa) return view(chave);
  return view(await chavesRepository.revogar(id, ator.userId));
}
