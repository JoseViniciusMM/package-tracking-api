import { fromNodeHeaders } from 'better-auth/node';
import { auth } from '../lib/auth.js';
import { naoAutenticado, proibido } from '../lib/erros.js';
import { chavesRepository } from '../repositories/chaves.repository.js';
import { remetentesRepository } from '../repositories/remetentes.repository.js';
import { hashChave } from '../services/chaves.service.js';

// Resolve o "ator" da requisição pelos dois planos de autenticação (RFP 5.1):
//   - consumo: Authorization: Bearer <chave de API>
//   - gestão:  cookie de sessão do BetterAuth
// Os dois chegam ao mesmo dono (userId) e ao mesmo papel, então o isolamento
// aplicado depois não sabe nem precisa saber por qual caminho o ator entrou.
async function resolverAtor(req) {
  const header = req.headers.authorization;
  if (header?.startsWith('Bearer ')) {
    const chave = await chavesRepository.buscarAtivaPorHash(hashChave(header.slice(7).trim()));
    if (!chave) throw naoAutenticado('Chave de API inválida ou revogada');
    // Último uso registrado sem segurar a resposta.
    chavesRepository.registrarUso(chave.id).catch(() => {});
    return { userId: chave.userId, papel: chave.user.role, via: 'chave', escopo: chave.escopo, chaveId: chave.id };
  }

  const sessao = await auth.api.getSession({ headers: fromNodeHeaders(req.headers) });
  if (!sessao) return null;
  return { userId: sessao.user.id, papel: sessao.user.role, via: 'sessao', escopo: 'leitura_escrita' };
}

// planos: quais mecanismos a rota aceita ('sessao', 'chave').
export function autenticar({ planos = ['sessao', 'chave'] } = {}) {
  return async (req, res, next) => {
    const ator = await resolverAtor(req);
    if (!ator) throw naoAutenticado();
    if (!planos.includes(ator.via)) {
      throw proibido(
        ator.via === 'chave'
          ? 'Esta rota de gestão exige sessão; chave de API não é aceita'
          : 'Esta rota exige chave de API',
      );
    }
    // Chave somente leitura não executa operação de escrita.
    if (ator.escopo === 'leitura' && !['GET', 'HEAD'].includes(req.method)) {
      throw proibido('A chave de API tem escopo somente leitura');
    }
    const remetente = await remetentesRepository.buscarPorUsuario(ator.userId);
    ator.remetenteId = remetente?.id ?? null;
    req.ator = ator;
    next();
  };
}

export function exigirPapel(...papeis) {
  return (req, res, next) => {
    if (!papeis.includes(req.ator.papel)) {
      throw proibido(`Operação permitida apenas para o papel: ${papeis.join(', ')}`);
    }
    next();
  };
}

// Remetente sem cadastro de Remetente ainda não pode despachar.
export function exigirRemetente(req, res, next) {
  if (!req.ator.remetenteId) {
    throw proibido('Cadastre o remetente em POST /v1/remetentes antes de operar pacotes');
  }
  next();
}
