import { cadastrarRemetente, meuRemetente } from '../services/remetentes.service.js';
import { criarChave, listarChaves, revogarChave } from '../services/chaves.service.js';
import { detalharRota } from '../services/rotas.service.js';
import { naoEncontrado } from '../lib/erros.js';

export const remetentesController = {
  async cadastrar(req, res) {
    res.status(201).json(await cadastrarRemetente(req.ator, req.valid.body));
  },

  async eu(req, res) {
    const remetente = await meuRemetente(req.ator);
    if (!remetente) throw naoEncontrado('Usuário ainda não cadastrou um remetente');
    res.json(remetente);
  },
};

export const chavesController = {
  async criar(req, res) {
    res.status(201).json(await criarChave(req.ator, req.valid.body));
  },

  async listar(req, res) {
    res.json(await listarChaves(req.ator, req.valid.query));
  },

  async revogar(req, res) {
    res.json(await revogarChave(req.ator, req.valid.params.id));
  },
};

export const rotasController = {
  async detalhar(req, res) {
    res.json(await detalharRota(req.valid.params.id));
  },
};
