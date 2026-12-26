import { resolverAtor } from '../services/autenticacao.service.js';
import { criarLoaders } from './loaders.js';
import { naoAutenticado, acessoNegado } from './erros.js';

export async function buildContext({ req }) {
  const { ator: usuario, motivo } = await resolverAtor(req);

  const temPapel = (...papeis) => Boolean(usuario && papeis.includes(usuario.papel));

  /** Equivale ao autenticar() do MS-A: precisa de sessão ou chave válida. */
  const exigirAutenticado = () => {
    if (!usuario) throw naoAutenticado(motivo);
    return usuario;
  };

  /** Equivale a autenticar() + exigirPapel(...papeis) do MS-A. */
  const exigirPapel = (...papeis) => {
    exigirAutenticado();
    if (!temPapel(...papeis)) throw acessoNegado(`Operação permitida apenas para o papel: ${papeis.join(', ')}.`);
    return usuario;
  };

  /** Chave somente leitura não executa mutation (mesma regra do MS-A). */
  const exigirEscrita = () => {
    exigirAutenticado();
    if (usuario.escopo === 'leitura') throw acessoNegado('A chave de API tem escopo somente leitura.');
    return usuario;
  };

  return { req, usuario, temPapel, exigirAutenticado, exigirPapel, exigirEscrita, loaders: criarLoaders() };
}
