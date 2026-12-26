import DataLoader from 'dataloader';
import { consultasRepository } from '../repositories/consultas.repository.js';

// Os resolvers de campo rodam uma vez por item da lista: 20 pacotes pedindo
// unidadeAtual e previsaoVigente seriam 1 + 20 + 20 consultas (N+1). O
// DataLoader junta os ids pedidos na mesma requisição e faz uma consulta por
// campo. É criado por requisição, então o cache nunca vaza entre usuários.

const porId = (linhas, chave, ids) => {
  const mapa = new Map(linhas.map((l) => [l[chave], l]));
  return ids.map((id) => mapa.get(id) ?? null);
};

const agrupadoPor = (linhas, chave, ids) => {
  const mapa = new Map(ids.map((id) => [id, []]));
  for (const l of linhas) mapa.get(l[chave])?.push(l);
  return ids.map((id) => mapa.get(id));
};

export function criarLoaders() {
  return {
    pacote: new DataLoader(async (ids) => porId(await consultasRepository.pacotesPorIds([...ids]), 'id', ids)),
    unidade: new DataLoader(async (ids) => porId(await consultasRepository.unidadesPorIds([...ids]), 'id', ids)),
    previsaoVigente: new DataLoader(async (ids) => porId(await consultasRepository.previsoesVigentes([...ids]), 'pacoteId', ids)),
    historicoPrevisoes: new DataLoader(async (ids) => agrupadoPor(await consultasRepository.previsoesPorPacotes([...ids]), 'pacoteId', ids)),
    tentativas: new DataLoader(async (ids) => agrupadoPor(await consultasRepository.tentativasPorPacotes([...ids]), 'pacoteId', ids)),
    ocorrencias: new DataLoader(async (ids) => agrupadoPor(await consultasRepository.ocorrenciasPorPacotes([...ids]), 'pacoteId', ids)),
  };
}
