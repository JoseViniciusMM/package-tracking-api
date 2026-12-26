import { prisma } from '../lib/prisma.js';
import { escopoDoAtor } from './pacotes.repository.js';
import { conexao } from './consultas.repository.js';

function escopo(ator) {
  const doPacote = escopoDoAtor(ator);
  return Object.keys(doPacote).length ? { pacote: doPacote } : {};
}

export const ocorrenciasRepository = {
  listar(ator, { tipo, aberta, primeiros, cursor }) {
    return conexao(prisma.ocorrencia, {
      where: {
        ...escopo(ator),
        ...(tipo ? { tipo } : {}),
        ...(aberta === undefined ? {} : { encerradaEm: aberta ? null : { not: null } }),
      },
      orderBy: [{ abertaEm: 'desc' }, { id: 'desc' }],
      primeiros,
      cursor,
    });
  },

  buscar(id, ator) {
    return prisma.ocorrencia.findFirst({ where: { id, ...escopo(ator) }, include: { pacote: true } });
  },

  buscarPorId(id) {
    return prisma.ocorrencia.findUnique({ where: { id } });
  },

  async encerrar(id, dados) {
    const { count } = await prisma.ocorrencia.updateMany({
      where: { id, encerradaEm: null },
      data: { ...dados, chaveAberta: null },
    });
    return count === 1;
  },
};
