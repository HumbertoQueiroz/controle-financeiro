import Fastify from 'fastify';
import cors from '@fastify/cors';
import multipart from '@fastify/multipart';
import {
  serializerCompiler,
  validatorCompiler,
  type ZodTypeProvider,
} from 'fastify-type-provider-zod';
import { usarMensagensEmPortugues } from '@controle/shared';
import { env } from './env.js';
import prismaPlugin from './plugins/prisma.js';
import authPlugin from './plugins/auth.js';
import errorHandler from './plugins/error-handler.js';
import limiteDeTentativas, {
  LIMITES_PADRAO,
  LIMITES_SEM_TRAVA,
  type LimitesDeTentativa,
} from './plugins/limite-de-tentativas.js';
import { authRoutes } from './modules/auth/auth.routes.js';
import { usersRoutes } from './modules/users/users.routes.js';
import { privacyRoutes } from './modules/privacy/privacy.routes.js';
import { peopleRoutes } from './modules/people/people.routes.js';
import { sharingRoutes } from './modules/sharing/sharing.routes.js';
import { cardsRoutes } from './modules/cards/cards.routes.js';
import { groupsRoutes } from './modules/groups/groups.routes.js';
import { reportsRoutes } from './modules/reports/reports.routes.js';
import { entriesRoutes } from './modules/entries/entries.routes.js';
import { participantesRoutes } from './modules/entries/participantes.routes.js';
import { categoriesRoutes } from './modules/categories/categories.routes.js';
import { accountsRoutes } from './modules/accounts/accounts.routes.js';
import { fornecedoresRoutes } from './modules/fornecedores/fornecedores.routes.js';
import { spacesRoutes } from './modules/spaces/spaces.routes.js';

/**
 * Monta a aplicação sem escutar porta.
 *
 * A separação entre montar e escutar é o que permite os testes de integração usarem
 * `app.inject()` — a requisição atravessa rota, validação, guards e serviço sem abrir
 * socket, o que deixa a suíte rápida e sem porta ocupada em paralelo.
 */
export async function buildApp(opcoes: { limites?: LimitesDeTentativa } = {}) {
  // Fora dos testes, o limite real; nos testes, sem trava, salvo quando o teste pede.
  const limites = opcoes.limites ?? (env.NODE_ENV === 'test' ? LIMITES_SEM_TRAVA : LIMITES_PADRAO);

  const app = Fastify({
    logger: env.NODE_ENV !== 'test',
    // Atrás do proxy da plataforma (Railway), `request.ip` seria sempre o do proxy. O IP vai
    // para o registro de aceite dos termos (LGPD), e um aceite com o IP do balanceador não
    // prova nada sobre quem aceitou.
    trustProxy: env.NODE_ENV === 'production',
  }).withTypeProvider<ZodTypeProvider>();

  // O mesmo schema Zod que valida a entrada descreve a saída — é o que impede um campo
  // novo no banco de vazar na resposta só por estar no objeto do Prisma.
  // As mensagens do Zod que o schema não nomeou saem em português, e a primeira delas vai
  // para a tela (ver `error-handler.ts`).
  usarMensagensEmPortugues();
  app.setValidatorCompiler(validatorCompiler);
  app.setSerializerCompiler(serializerCompiler);

  await app.register(errorHandler);
  await app.register(cors, { origin: env.APP_URL, credentials: true });
  await app.register(prismaPlugin);
  await app.register(authPlugin);
  await app.register(limiteDeTentativas, { limites });
  // `attachFieldsToBody: false` mantém o arquivo como stream: carregar o CSV inteiro na
  // memória antes de saber se o usuário pode importar seria trabalho jogado fora.
  await app.register(multipart, { limits: { files: 1, fileSize: 5 * 1024 * 1024 } });

  app.get('/health', async () => ({ status: 'ok' }));

  await app.register(authRoutes);
  await app.register(usersRoutes);
  await app.register(privacyRoutes);
  await app.register(peopleRoutes);
  await app.register(sharingRoutes);
  await app.register(cardsRoutes);
  await app.register(groupsRoutes);
  await app.register(reportsRoutes);
  await app.register(entriesRoutes);
  await app.register(participantesRoutes);
  await app.register(categoriesRoutes);
  await app.register(accountsRoutes);
  await app.register(fornecedoresRoutes);
  await app.register(spacesRoutes);

  return app;
}
