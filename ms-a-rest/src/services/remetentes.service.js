import { conflito } from '../lib/erros.js';
import { remetentesRepository } from '../repositories/remetentes.repository.js';

export function remetenteView(r) {
  return {
    id: r.id,
    razaoSocial: r.razaoSocial,
    documento: r.documento,
    limiarNotificacaoHoras: r.limiarNotificacaoHoras,
    prazosPorServico: r.prazosPorServico,
    criadoEm: r.criadoEm.toISOString(),
  };
}

// Um usuário responde por um único remetente. Documento repetido cai no
// P2002 e vira 409 no errorHandler.
export async function cadastrarRemetente(ator, dados) {
  if (ator.papel === 'operador') {
    throw conflito('papel_incompativel', 'Operador não pode ser cadastrado como remetente');
  }
  if (await remetentesRepository.buscarPorUsuario(ator.userId)) {
    throw conflito('remetente_ja_cadastrado', 'Este usuário já possui um remetente cadastrado');
  }
  const remetente = await remetentesRepository.criar({ ...dados, userId: ator.userId });
  return remetenteView(remetente);
}

export async function meuRemetente(ator) {
  const r = await remetentesRepository.buscarPorUsuario(ator.userId);
  return r ? remetenteView(r) : null;
}
