import { ZodError, z } from 'zod';
import { Prisma } from '@prisma/client';
import { AppError } from '../lib/erros.js';

// Traduz erros conhecidos do Prisma para a semântica HTTP da API.
function deErroPrisma(err) {
  switch (err.code) {
    case 'P2025': // registro não encontrado em update/delete
      return new AppError(404, 'nao_encontrado', 'Recurso não encontrado');
    case 'P2002': // violação de unicidade
      return new AppError(409, 'conflito_unicidade', 'Já existe um registro com estes dados', {
        campos: err.meta?.target ?? err.meta?.driverAdapterError?.cause?.constraint?.fields,
      });
    case 'P2003': // FK aponta para registro inexistente
      return new AppError(422, 'referencia_invalida', 'Referência a registro inexistente');
    default:
      return null;
  }
}

// O Express reconhece o handler de erro pelos 4 parâmetros, por isso o "next" fica.
// No Express 5, erros lançados em handlers async chegam aqui sozinhos.
export function errorHandler(err, req, res, next) {
  let erro = err;

  if (err instanceof ZodError) {
    erro = new AppError(422, 'entrada_invalida', 'Entrada inválida', z.flattenError(err));
  } else if (err instanceof Prisma.PrismaClientKnownRequestError) {
    erro = deErroPrisma(err) ?? err;
  } else if (err?.type === 'entity.parse.failed') {
    erro = new AppError(422, 'json_invalido', 'Corpo da requisição não é um JSON válido');
  }

  const status = erro.status ?? erro.statusCode ?? 500;

  if (status >= 500) {
    console.error(err);
  }

  const corpo = {
    erro: status >= 500 ? 'erro_interno' : (erro.code ?? 'erro'),
    // Nunca devolver detalhes internos (stack, SQL) em erro 5xx.
    mensagem: status >= 500 ? 'Erro interno do servidor' : erro.message,
  };
  if (status < 500 && erro.detalhes) corpo.detalhes = erro.detalhes;

  res.status(status).json(corpo);
}
