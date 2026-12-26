import * as pacotes from '../services/pacotes.service.js';
import { registrarEvento, registrarLote } from '../services/eventos.service.js';

export const pacotesController = {
  async despachar(req, res) {
    const pacote = await pacotes.despachar(req.ator, req.valid.body);
    res.status(201).location(`/v1/pacotes/${pacote.codigoRastreio}`).json(pacote);
  },

  async listar(req, res) {
    res.json(await pacotes.listar(req.ator, req.valid.query));
  },

  async consultar(req, res) {
    res.json(await pacotes.consultar(req.ator, req.valid.params.codigo));
  },

  async cancelar(req, res) {
    res.json(await pacotes.cancelar(req.ator, req.valid.params.codigo));
  },

  async linhaDoTempo(req, res) {
    res.json(await pacotes.linhaDoTempo(req.ator, req.valid.params.codigo, req.valid.query));
  },

  // 202 para evento novo, 200 para duplicata reconhecida (RFP 4.2).
  async ingerirEvento(req, res) {
    const r = await registrarEvento(req.ator, req.valid.params.codigo, req.valid.body);
    res.status(r.duplicado ? 200 : 202).json(r);
  },

  async ingerirLote(req, res) {
    res.json(await registrarLote(req.ator, req.valid.body.eventos));
  },

  async previsao(req, res) {
    res.json(await pacotes.previsao(req.ator, req.valid.params.codigo, req.valid.query));
  },

  async registrarTentativa(req, res) {
    const r = await pacotes.registrarTentativa(req.ator, req.valid.params.codigo, req.valid.body);
    res.status(r.duplicado ? 200 : 201).json(r);
  },

  async redirecionar(req, res) {
    res.json(await pacotes.redirecionar(req.ator, req.valid.params.codigo, req.valid.body));
  },

  async ocorrencias(req, res) {
    res.json(await pacotes.ocorrencias(req.ator, req.valid.params.codigo, req.valid.query));
  },

  async rastreioPublico(req, res) {
    res.set('Cache-Control', 'public, max-age=30');
    res.json(await pacotes.rastreioPublico(req.valid.params.codigo));
  },
};
