// Qualquer rota não mapeada cai aqui e responde 404 no mesmo formato de erro da API.
export function notFound(req, res) {
  res.status(404).json({
    erro: 'nao_encontrado',
    mensagem: `Rota ${req.method} ${req.originalUrl} não existe`,
  });
}
