import { z } from 'zod';
import { instanteData, paginacaoQuery, uf } from './comum.schema.js';

export const ESTADOS = [
  'criado', 'coletado', 'em_transito', 'em_unidade', 'saiu_para_entrega',
  'entregue', 'tentativa_frustrada', 'devolvido', 'extraviado', 'cancelado',
];

export const enderecoSchema = z.object({
  logradouro: z.string().trim().min(1).max(200),
  numero: z.string().trim().min(1).max(20),
  complemento: z.string().trim().max(100).optional(),
  bairro: z.string().trim().min(1).max(100),
  municipio: z.string().trim().min(1).max(100),
  uf,
  cep: z.string().regex(/^\d{8}$/, 'CEP com 8 dígitos'),
});

export const despacharPacoteSchema = z.object({
  unidadeOrigem: z.string().min(1).describe('código da unidade de coleta'),
  servico: z.enum(['padrao', 'expresso']),
  destinatario: z.object({
    nome: z.string().trim().min(2).max(200),
    documento: z.string().regex(/^(\d{11}|\d{14})$/).optional(),
  }),
  endereco: enderecoSchema,
  pesoGramas: z.number().int().positive().max(30_000_000),
  dimensoes: z.object({
    alturaCm: z.number().positive().max(500),
    larguraCm: z.number().positive().max(500),
    comprimentoCm: z.number().positive().max(500),
  }),
  valorDeclarado: z.number().nonnegative().max(1_000_000).optional(),
});

export const listarPacotesQuery = paginacaoQuery.extend({
  estado: z.enum(ESTADOS).optional(),
  ufDestino: uf.optional(),
  municipioDestino: z.string().min(1).optional(),
  despachadoDe: instanteData.optional(),
  despachadoAte: instanteData.optional(),
});

export const redirecionarSchema = z.object({
  destinatario: z
    .object({ nome: z.string().trim().min(2).max(200), documento: z.string().regex(/^(\d{11}|\d{14})$/).optional() })
    .optional(),
  endereco: enderecoSchema,
  motivo: z.string().trim().max(300).optional(),
});

export const tentativaSchema = z.object({
  unidade: z.string().min(1),
  motivo: z.enum(['destinatario_ausente', 'endereco_nao_localizado', 'recusado', 'area_de_risco', 'outro']),
  observacao: z.string().trim().max(500).optional(),
  tentadaEm: z.iso.datetime({ offset: true }),
  reagendadaPara: instanteData.optional(),
  idOrigem: z.string().min(1).max(200).optional(),
  origem: z.string().min(1).max(100).default('api:tentativas'),
  latitude: z.number().min(-90).max(90).optional(),
  longitude: z.number().min(-180).max(180).optional(),
});
