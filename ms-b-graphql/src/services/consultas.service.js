import { naoEncontrado } from '../lib/erros.js';
import { ESTADOS_TERMINAIS } from '../domain/maquinaEstados.js';
import { pacotesRepository } from '../repositories/pacotes.repository.js';
import { consultasRepository } from '../repositories/consultas.repository.js';

const HORA = 3_600_000;

// As regras das consultas moram aqui (isolamento, 404, horas sem sinal); o
// resolver só confere a autenticação e valida a entrada.
export const consultasService = {
  // Mesmo repositório do MS-A: pacote de outro remetente volta null.
  buscarPacote(ator, codigoRastreio) {
    return pacotesRepository.buscarPorCodigo(codigoRastreio, ator);
  },

  listarPacotes(ator, filtros) {
    return consultasRepository.listarPacotes(ator, filtros);
  },

  async linhaDoTempo(ator, { codigoRastreio, primeiros, cursor }) {
    const pacote = await pacotesRepository.buscarPorCodigo(codigoRastreio, ator);
    if (!pacote) throw naoEncontrado(`Pacote ${codigoRastreio} não encontrado`);
    return consultasRepository.eventosDoPacote(pacote.id, { primeiros, cursor });
  },

  eventosDoPacote(pacoteId, paginacao) {
    return consultasRepository.eventosDoPacote(pacoteId, paginacao);
  },

  // Pacote encerrado não está "sem sinal": o relógio para no estado terminal.
  horasSemSinal(pacote, agora = Date.now()) {
    if (ESTADOS_TERMINAIS.includes(pacote.estado)) return 0;
    const desde = pacote.ultimoEventoEm ?? pacote.despachadoEm;
    return Math.round(((agora - desde) / HORA) * 100) / 100;
  },
};
