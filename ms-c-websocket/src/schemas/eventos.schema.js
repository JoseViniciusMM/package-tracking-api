import { z } from 'zod';
import { instante } from './comum.schema.js';

export const TIPOS_EVENTO = [
  'coletado', 'saiu_da_unidade', 'chegou_em_unidade', 'saiu_para_entrega',
  'entregue', 'tentativa_frustrada', 'devolvido_ao_remetente', 'extraviado',
];

// recebidoEm não faz parte da entrada: é sempre carimbado pelo servidor.
export const eventoSchema = z.strictObject({
  idOrigem: z.string().min(1).max(200).optional(),
  tipo: z.enum(TIPOS_EVENTO),
  unidade: z.string().min(1).describe('código da unidade onde o fato ocorreu'),
  ocorridoEm: instante,
  origem: z.string().min(1).max(100).describe('dispositivo/sistema emissor'),
  latitude: z.number().min(-90).max(90).optional(),
  longitude: z.number().min(-180).max(180).optional(),
  recebedor: z.string().trim().max(200).optional(),
});

export const eventoLoteSchema = eventoSchema.extend({
  codigoRastreio: z.string().regex(/^[A-Z]{2}\d{9}[A-Z]{2}$/),
});

// Os itens são validados um a um no service, para que um item inválido seja
// rejeitado sozinho em vez de derrubar o lote inteiro.
export const loteSchema = z.object({
  eventos: z.array(z.unknown()).min(1).max(500),
});
