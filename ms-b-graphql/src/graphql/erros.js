import { ZodError } from 'zod';
import { GraphQLError } from 'graphql';
import { Prisma } from '@prisma/client';


const CODIGO_POR_STATUS = {
  400: 'BAD_USER_INPUT',
  401: 'UNAUTHENTICATED',
  403: 'FORBIDDEN',
  404: 'NOT_FOUND',
  409: 'CONFLICT',
  422: 'BAD_USER_INPUT',
};

export function formatarErro(erroFormatado, erroOriginal) {
  const origem = erroOriginal?.originalError ?? erroOriginal;
  const { path } = erroFormatado;

  if (origem instanceof ZodError) {
    return {
      message: `Erro de validação. ${origem.issues.length} campo(s) inválido(s).`,
      path,
      extensions: {
        code: 'BAD_USER_INPUT',
        errors: origem.issues.map((i) => ({ path: i.path.join('.'), message: i.message })),
      },
    };
  }

  if (origem instanceof Prisma.PrismaClientKnownRequestError) {
    if (origem.code === 'P2002') return { message: 'Registro duplicado.', path, extensions: { code: 'CONFLICT' } };
    if (origem.code === 'P2025') return { message: 'Registro não encontrado.', path, extensions: { code: 'NOT_FOUND' } };
  }

  // AppError do MS-A (src/lib/erros.js): status HTTP + código estável do erro.
  const status = origem?.status ?? origem?.statusCode;
  if (status && status < 500) {
    return {
      message: origem.message,
      path,
      extensions: {
        code: CODIGO_POR_STATUS[status] ?? 'BAD_USER_INPUT',
        statusCode: status,
        ...(origem.code && { erro: origem.code }),
        ...(origem.detalhes && { detalhes: origem.detalhes }),
      },
    };
  }

  // Guardas do contexto e erros do próprio Apollo (query malformada) já vêm prontos.
  if (origem instanceof GraphQLError || erroFormatado.extensions?.code !== 'INTERNAL_SERVER_ERROR') {
    return erroFormatado;
  }

  // Inesperado: mesma regra do REST do MS-A, que nunca devolve detalhe de erro 5xx.
  console.error(origem);
  return { message: 'Erro interno.', path, extensions: { code: 'INTERNAL_SERVER_ERROR' } };
}

export function naoAutenticado(mensagem = 'Não autenticado.') {
  return new GraphQLError(mensagem, { extensions: { code: 'UNAUTHENTICATED', statusCode: 401 } });
}

export function acessoNegado(mensagem = 'Acesso negado: permissão insuficiente.') {
  return new GraphQLError(mensagem, { extensions: { code: 'FORBIDDEN', statusCode: 403 } });
}
