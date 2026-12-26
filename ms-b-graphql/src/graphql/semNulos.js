// O GraphQL entrega null para argumento informado como null, e o Zod trataria
// null como valor. Remove essas chaves antes de validar.
export const semNulos = (obj = {}) =>
  Object.fromEntries(Object.entries(obj).filter(([, v]) => v !== null && v !== undefined));
