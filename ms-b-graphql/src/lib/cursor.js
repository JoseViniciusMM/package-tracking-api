import { entradaInvalida } from './erros.js';

// Cursor opaco: o cliente não deve depender do formato, só repassar o valor.
export function codificarCursor(id) {
  return Buffer.from(id, 'utf8').toString('base64url');
}

export function decodificarCursor(cursor) {
  if (!cursor) return undefined;
  const id = Buffer.from(cursor, 'base64url').toString('utf8');
  if (!/^[0-9a-f-]{36}$/i.test(id)) {
    throw entradaInvalida('cursor_invalido', 'Cursor de paginação inválido');
  }
  return id;
}

// Busca limite+1 itens: o item extra só serve para saber se existe próxima página.
export async function paginar(delegate, { where, orderBy, include, select, limite, cursor }) {
  const id = decodificarCursor(cursor);
  const itens = await delegate.findMany({
    where,
    orderBy,
    include,
    select,
    take: limite + 1,
    ...(id ? { cursor: { id }, skip: 1 } : {}),
  });
  const temProxima = itens.length > limite;
  const pagina = temProxima ? itens.slice(0, limite) : itens;
  return {
    itens: pagina,
    paginaInfo: {
      temProxima,
      cursorFinal: pagina.length ? codificarCursor(pagina.at(-1).id) : null,
    },
  };
}
