import express from 'express';
import { ApolloServer } from '@apollo/server';
import { expressMiddleware } from '@as-integrations/express5';
import { ApolloServerPluginLandingPageLocalDefault } from '@apollo/server/plugin/landingPage/default';
import { typeDefs } from './typeDefs/index.js';
import { resolvers } from './resolvers/index.js';
import { buildContext } from './context.js';
import { formatarErro } from './erros.js';

/** Registra POST /graphql no app Express; GET /graphql no navegador abre o Apollo Sandbox. */
export async function montarGraphQL(app) {
  const server = new ApolloServer({
    typeDefs,
    resolvers,
    formatError: formatarErro,
    // O schema é a documentação do serviço (o "Swagger" do GraphQL).
    introspection: true,
    // Stack trace nunca vai na resposta (RFP 6.1).
    includeStacktraceInErrorResponses: false,
    // Playground (Apollo Sandbox) em GET /graphql também no container, que roda
    // com NODE_ENV=production: é por ele que o serviço é demonstrado.
    plugins: [ApolloServerPluginLandingPageLocalDefault({ embed: true })],
  });

  await server.start();

  app.use('/graphql', express.json(), expressMiddleware(server, { context: buildContext }));

  return server;
}
