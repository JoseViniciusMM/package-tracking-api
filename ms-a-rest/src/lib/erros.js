// Erro de domínio com status HTTP. Os services lançam; o errorHandler formata.
export class AppError extends Error {
  constructor(status, codigo, mensagem, detalhes) {
    super(mensagem);
    this.status = status;
    this.code = codigo;
    this.detalhes = detalhes;
  }
}

export const naoEncontrado = (mensagem = 'Recurso não encontrado') =>
  new AppError(404, 'nao_encontrado', mensagem);

export const conflito = (codigo, mensagem, detalhes) =>
  new AppError(409, codigo, mensagem, detalhes);

export const entradaInvalida = (codigo, mensagem, detalhes) =>
  new AppError(422, codigo, mensagem, detalhes);

export const naoAutenticado = (mensagem = 'Autenticação necessária') =>
  new AppError(401, 'nao_autenticado', mensagem);

export const proibido = (mensagem) => new AppError(403, 'proibido', mensagem);
