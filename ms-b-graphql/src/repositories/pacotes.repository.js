import { prisma } from '../lib/prisma.js';
import { paginar } from '../lib/cursor.js';

const UUID_NULO = '00000000-0000-0000-0000-000000000000';

// Filtro de isolamento (RFP 5.4): o operador enxerga a malha inteira, o remetente
// só os próprios pacotes. É aplicado dentro do WHERE, então o pacote alheio
// simplesmente "não existe" para quem consulta, e a resposta é 404.
export function escopoDoAtor(ator) {
  if (ator.papel === 'operador') return {};
  return { remetenteId: ator.remetenteId ?? UUID_NULO };
}

export const incluirDetalhe = {
  remetente: { select: { id: true, razaoSocial: true } },
  unidadeOrigem: true,
  unidadeDestino: true,
  unidadeAtual: true,
};

export const pacotesRepository = {
  criar(dados, db = prisma) {
    return db.pacote.create({ data: dados, include: incluirDetalhe });
  },

  buscarPorCodigo(codigoRastreio, ator, db = prisma) {
    return db.pacote.findFirst({
      where: { codigoRastreio, ...(ator ? escopoDoAtor(ator) : {}) },
      include: incluirDetalhe,
    });
  },

  listar(ator, { estado, ufDestino, municipioDestino, despachadoDe, despachadoAte, limite, cursor }) {
    return paginar(prisma.pacote, {
      where: {
        ...escopoDoAtor(ator),
        ...(estado ? { estado } : {}),
        ...(ufDestino ? { uf: ufDestino } : {}),
        ...(municipioDestino ? { municipio: { equals: municipioDestino, mode: 'insensitive' } } : {}),
        ...(despachadoDe || despachadoAte
          ? { despachadoEm: { ...(despachadoDe && { gte: despachadoDe }), ...(despachadoAte && { lte: despachadoAte }) } }
          : {}),
      },
      orderBy: [{ despachadoEm: 'desc' }, { id: 'desc' }],
      include: { unidadeAtual: true },
      limite,
      cursor,
    });
  },

  atualizar(id, dados, db = prisma) {
    return db.pacote.update({ where: { id }, data: dados, include: incluirDetalhe });
  },

  // Trava a linha do pacote até o fim da transação. Duas ingestões simultâneas
  // do mesmo pacote passam a ser processadas uma depois da outra, e o estado
  // recalculado nunca se baseia numa linha do tempo desatualizada.
  async travar(id, db) {
    await db.$queryRaw`SELECT id FROM pacote WHERE id = ${id}::uuid FOR UPDATE`;
  },

  // Cancelamento atômico: só muda se ainda estiver "criado" e sem eventos.
  async cancelarSeCriado(id) {
    const { count } = await prisma.pacote.updateMany({
      where: { id, estado: 'criado', eventos: { none: {} } },
      data: { estado: 'cancelado', canceladoEm: new Date() },
    });
    return count === 1;
  },
};
