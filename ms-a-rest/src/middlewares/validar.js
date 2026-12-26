// Valida body, query e params com Zod. O resultado (já convertido e com
// defaults) fica em req.valid, porque no Express 5 req.query é somente leitura.
// Um ZodError lançado aqui vira 422 no errorHandler.
export function validar({ body, query, params } = {}) {
  return (req, res, next) => {
    req.valid = {
      body: body ? body.parse(req.body ?? {}) : req.body,
      query: query ? query.parse(req.query) : req.query,
      params: params ? params.parse(req.params) : req.params,
    };
    next();
  };
}
