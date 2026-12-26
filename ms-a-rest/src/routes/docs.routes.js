import { readFileSync } from 'node:fs';
import { Router } from 'express';
import swaggerUi from 'swagger-ui-express';
import YAML from 'yaml';

// A especificação versionada na raiz é a fonte única: servida como está e renderizada no Swagger.
const texto = readFileSync(new URL('../../openapi.yaml', import.meta.url), 'utf8');
const spec = YAML.parse(texto);

export const docsRouter = Router();

docsRouter.get('/openapi.yaml', (req, res) => res.type('application/yaml').send(texto));
docsRouter.get('/openapi.json', (req, res) => res.json(spec));
docsRouter.use(
  '/docs',
  swaggerUi.serve,
  swaggerUi.setup(spec, {
    customSiteTitle: 'WS-10 · MS-A',
    swaggerOptions: { persistAuthorization: true, withCredentials: true },
  }),
);
