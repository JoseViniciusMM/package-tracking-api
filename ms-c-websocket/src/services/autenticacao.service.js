import { fromNodeHeaders } from 'better-auth/node';
import { auth } from '../lib/auth.js';
import { chavesRepository } from '../repositories/chaves.repository.js';
import { remetentesRepository } from '../repositories/remetentes.repository.js';
import { hashChave } from './chaves.service.js';

/**
 * Resolve o ator pelos mesmos dois planos do MS-A (RFP 5.1):
 *   - consumo: Authorization: Bearer <chave de API>
 *   - gestão:  cookie de sessão do BetterAuth
 * O ator tem o mesmo formato do req.ator do MS-A ({ userId, papel, escopo, via,
 * remetenteId }), então os repositórios copiados de lá funcionam sem mudança.
 * Nunca lança: quem decide se a operação exige autenticação são as guardas do contexto.
 */
export async function resolverAtor(req) {
  let ator = null;

  const header = req.headers.authorization;
  if (header?.startsWith('Bearer ')) {
    const chave = await chavesRepository.buscarAtivaPorHash(hashChave(header.slice(7).trim()));
    if (!chave) return { ator: null, motivo: 'Chave de API inválida ou revogada.' };
    chavesRepository.registrarUso(chave.id).catch(() => {});
    ator = { userId: chave.userId, papel: chave.user.role, via: 'chave', escopo: chave.escopo };
  } else {
    const sessao = await auth.api.getSession({ headers: fromNodeHeaders(req.headers) });
    if (sessao) ator = { userId: sessao.user.id, papel: sessao.user.role, via: 'sessao', escopo: 'leitura_escrita' };
  }

  if (!ator) return { ator: null };
  const remetente = await remetentesRepository.buscarPorUsuario(ator.userId);
  return { ator: { ...ator, remetenteId: remetente?.id ?? null } };
}
