import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { definirFornecedorSchema, fornecedorSchema } from '@controle/shared';
import { z } from 'zod';
import * as service from './fornecedores.service.js';

/**
 * Fornecedores: o apelido e a categoria padrão de cada descrição do extrato.
 *
 * Não há POST nem DELETE. O fornecedor não é cadastrado: ele existe porque apareceu numa
 * fatura, e o que se guarda é apenas o que a pessoa decidiu sobre ele. Um `PUT` idempotente
 * cobre nomear, renomear e desnomear.
 */
export async function fornecedoresRoutes(app: FastifyInstance) {
  const rotas = app.withTypeProvider<ZodTypeProvider>();

  rotas.addHook('preHandler', app.requireAuth);

  rotas.get(
    '/fornecedores',
    { schema: { response: { 200: z.array(fornecedorSchema) } } },
    async (request) => service.listar(app.prisma, request.usuario!.id),
  );

  rotas.put(
    '/fornecedores',
    {
      schema: {
        body: definirFornecedorSchema,
        response: {
          200: z.object({
            chave: z.string(),
            apelido: z.string().nullable(),
            categoriaId: z.string().uuid().nullable(),
          }),
        },
      },
    },
    async (request) => service.definir(app.prisma, request.usuario!.id, request.body),
  );
}
