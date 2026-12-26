import { conflito, naoEncontrado } from '../lib/erros.js';
import { ocorrenciasRepository } from '../repositories/ocorrencias.repository.js';

const HORA = 3_600_000;
const SEM_SINAL = ['parado', 'extravio_suspeito'];

export const ocorrenciasService = {
  listar(ator, filtros) {
    return ocorrenciasRepository.listar(ator, filtros);
  },

  async encerrar(ator, { id, justificativa }, agora = new Date()) {
    const ocorrencia = await ocorrenciasRepository.buscar(id, ator);
    if (!ocorrencia) throw naoEncontrado('Ocorrência não encontrada');
    const jaEncerrada = () =>
      conflito('ocorrencia_encerrada', 'A ocorrência já está encerrada', { encerradaEm: ocorrencia.encerradaEm?.toISOString() });
    if (ocorrencia.encerradaEm) throw jaEncerrada();

    const { pacote } = ocorrencia;
    const desde = pacote.ultimoEventoEm ?? pacote.despachadoEm;
    const encerrou = await ocorrenciasRepository.encerrar(id, {
      encerradaEm: agora,
      justificativaEncerramento: justificativa,
      ...(SEM_SINAL.includes(ocorrencia.tipo) && { horasSemSinal: Math.round(((agora - desde) / HORA) * 100) / 100 }),
    });
    if (!encerrou) throw jaEncerrada();

    return ocorrenciasRepository.buscarPorId(id);
  },
};
