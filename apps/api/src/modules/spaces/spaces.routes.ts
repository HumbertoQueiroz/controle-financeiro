import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import {
  aceitarConviteSchema,
  alterarPapelSchema,
  atualizarEspacoSchema,
  contagemDeSolicitacoesSchema,
  convidarMembroSchema,
  conviteDeEspacoCriadoSchema,
  conviteDeEspacoPublicoSchema,
  criarEspacoSchema,
  contestarCompraSchema,
  criarSolicitacaoSchema,
  decidirSolicitacaoSchema,
  definirEspacoPadraoSchema,
  espacoResumoSchema,
  familiaSchema,
  liberacoesDeVisaoSchema,
  liberarVisaoSchema,
  solicitacaoSchema,
  usuarioAutenticadoSchema,
} from '@controle/shared';
import { z } from 'zod';
import { NOME_DO_COOKIE, opcoesDoCookie } from '../../plugins/auth.js';
import { obterSessao } from '../auth/auth.service.js';
import * as espacos from './spaces.service.js';
import * as solicitacoes from './solicitacoes.service.js';

const ok = z.object({ ok: z.boolean() });
const paramsUsuario = z.object({ usuarioId: z.string().uuid() });
const paramsId = z.object({ id: z.string().uuid() });
const paramsToken = z.object({ token: z.string().min(20) });

/**
 * Espaço (a casa), membros, convites para a família, liberação de visão e solicitações.
 *
 * Os papéis mínimos estão declarados rota a rota. O padrão do `requireAuth` — leitura para
 * leitor, escrita para editor — erraria nos dois sentidos aqui: sair do espaço e liberar a
 * própria visão são direitos de qualquer membro, e convidar é só do dono.
 */
export async function spacesRoutes(app: FastifyInstance) {
  const rotas = app.withTypeProvider<ZodTypeProvider>();

  rotas.register(async (protegidas) => {
    const r = protegidas.withTypeProvider<ZodTypeProvider>();
    r.addHook('preHandler', app.requireAuth);

    // ------------------------------------------------------------ espaços do usuário
    r.get(
      '/espacos',
      { schema: { response: { 200: z.array(espacoResumoSchema) } } },
      async (request) => espacos.listarMeus(app.prisma, request.usuario!.id),
    );

    r.post(
      '/espacos',
      {
        config: { papel: 'VIEWER' },
        schema: { body: criarEspacoSchema, response: { 201: espacoResumoSchema } },
      },
      async (request, reply) =>
        reply.status(201).send(await espacos.criar(app.prisma, request.usuario!.id, request.body)),
    );

    r.put(
      '/espacos/padrao',
      {
        config: { papel: 'VIEWER' },
        schema: { body: definirEspacoPadraoSchema, response: { 200: ok } },
      },
      async (request) =>
        espacos.definirPadrao(app.prisma, request.usuario!.id, request.body.espacoId),
    );

    // ------------------------------------------------------------ família do espaço ativo
    r.get('/familia', { schema: { response: { 200: familiaSchema } } }, async (request) =>
      espacos.verFamilia(app.prisma, request.contexto!),
    );

    r.patch(
      '/familia',
      {
        config: { papel: 'OWNER' },
        schema: { body: atualizarEspacoSchema, response: { 200: ok } },
      },
      async (request) => espacos.renomear(app.prisma, request.contexto!, request.body),
    );

    r.patch(
      '/familia/membros/:usuarioId',
      {
        config: { papel: 'OWNER' },
        schema: { params: paramsUsuario, body: alterarPapelSchema, response: { 200: ok } },
      },
      async (request) =>
        espacos.alterarPapel(
          app.prisma,
          request.contexto!,
          request.params.usuarioId,
          request.body.papel,
        ),
    );

    /** Tirar alguém é do dono; sair por conta própria é de qualquer um (o service decide). */
    r.delete(
      '/familia/membros/:usuarioId',
      { config: { papel: 'VIEWER' }, schema: { params: paramsUsuario, response: { 200: ok } } },
      async (request) => espacos.remover(app.prisma, request.contexto!, request.params.usuarioId),
    );

    r.post(
      '/familia/convites',
      {
        config: { papel: 'OWNER' },
        schema: { body: convidarMembroSchema, response: { 201: conviteDeEspacoCriadoSchema } },
      },
      async (request, reply) =>
        reply.status(201).send(await espacos.convidar(app.prisma, request.contexto!, request.body)),
    );

    r.delete(
      '/familia/convites/:id',
      { config: { papel: 'OWNER' }, schema: { params: paramsId, response: { 200: ok } } },
      async (request) => espacos.revogarConvite(app.prisma, request.contexto!, request.params.id),
    );

    // ------------------------------------------------------------ liberação de visão
    r.get(
      '/familia/visao',
      { schema: { response: { 200: liberacoesDeVisaoSchema } } },
      async (request) => espacos.listarLiberacoes(app.prisma, request.contexto!),
    );

    r.post(
      '/familia/visao',
      { config: { papel: 'VIEWER' }, schema: { body: liberarVisaoSchema, response: { 200: ok } } },
      async (request) =>
        espacos.liberarVisao(app.prisma, request.contexto!, request.body.usuarioId),
    );

    r.delete(
      '/familia/visao/:usuarioId',
      { config: { papel: 'VIEWER' }, schema: { params: paramsUsuario, response: { 200: ok } } },
      async (request) =>
        espacos.desfazerLiberacao(app.prisma, request.contexto!, request.params.usuarioId),
    );

    // ------------------------------------------------------------ solicitações
    r.get(
      '/solicitacoes',
      {
        schema: {
          // `z.coerce.boolean` leria "false" como verdadeiro: qualquer texto não vazio é truthy.
          querystring: z.object({
            pendentes: z
              .enum(['true', 'false'])
              .default('false')
              .transform((valor) => valor === 'true'),
          }),
          response: { 200: z.array(solicitacaoSchema) },
        },
      },
      async (request) =>
        solicitacoes.listar(app.prisma, request.contexto!, request.query.pendentes),
    );

    r.get(
      '/solicitacoes/contagem',
      { schema: { response: { 200: contagemDeSolicitacoesSchema } } },
      async (request) => solicitacoes.contarPendentes(app.prisma, request.contexto!),
    );

    r.post(
      '/solicitacoes',
      {
        config: { papel: 'COLLABORATOR' },
        schema: { body: criarSolicitacaoSchema, response: { 201: solicitacaoSchema } },
      },
      async (request, reply) =>
        reply
          .status(201)
          .send(await solicitacoes.criar(app.prisma, request.contexto!, request.body)),
    );

    // "Não fui eu" na compra do cartão de outro membro. Quem deve e tem a própria ficha aqui.
    r.post(
      '/solicitacoes/contestar',
      {
        config: { papel: 'COLLABORATOR' },
        schema: { body: contestarCompraSchema, response: { 201: solicitacaoSchema } },
      },
      async (request, reply) =>
        reply
          .status(201)
          .send(await solicitacoes.contestar(app.prisma, request.contexto!, request.body)),
    );

    r.post(
      '/solicitacoes/:id/aprovar',
      {
        schema: {
          params: paramsId,
          body: decidirSolicitacaoSchema,
          response: { 200: solicitacaoSchema },
        },
      },
      async (request) =>
        solicitacoes.aprovar(
          app.prisma,
          request.contexto!,
          request.params.id,
          request.body.observacao,
        ),
    );

    r.post(
      '/solicitacoes/:id/recusar',
      {
        schema: {
          params: paramsId,
          body: decidirSolicitacaoSchema,
          response: { 200: solicitacaoSchema },
        },
      },
      async (request) =>
        solicitacoes.recusar(
          app.prisma,
          request.contexto!,
          request.params.id,
          request.body.observacao,
        ),
    );

    // ------------------------------------------------------------ aceite logado
    r.post(
      '/convite-familia/:token/entrar',
      { config: { papel: 'VIEWER' }, schema: { params: paramsToken, response: { 200: ok } } },
      async (request, reply) => {
        const { espacoId } = await espacos.aceitarLogado(
          app.prisma,
          request.params.token,
          request.usuario!.id,
        );
        await espacos.definirPadrao(app.prisma, request.usuario!.id, espacoId);

        return reply.header('Referrer-Policy', 'no-referrer').send({ ok: true });
      },
    );
  });

  // ------------------------------------------------------------ rotas públicas do convite
  rotas.get(
    '/convite-familia/:token',
    { schema: { params: paramsToken, response: { 200: conviteDeEspacoPublicoSchema } } },
    async (request, reply) =>
      reply
        .header('Referrer-Policy', 'no-referrer')
        .header('X-Robots-Tag', 'noindex, nofollow')
        .send(await espacos.verConvite(app.prisma, request.params.token)),
  );

  rotas.post(
    '/convite-familia/:token/aceitar',
    {
      schema: {
        params: paramsToken,
        body: aceitarConviteSchema,
        response: { 200: usuarioAutenticadoSchema },
      },
    },
    async (request, reply) => {
      const { usuarioId } = await espacos.aceitarCriandoConta(
        app.prisma,
        request.params.token,
        request.body,
        {
          ip: request.ip,
          userAgent:
            typeof request.headers['user-agent'] === 'string'
              ? request.headers['user-agent']
              : undefined,
        },
      );

      const sessao = await obterSessao(app.prisma, usuarioId);
      const token = app.jwt.sign({ sub: usuarioId, papel: 'USER' });

      return reply
        .header('Referrer-Policy', 'no-referrer')
        .setCookie(NOME_DO_COOKIE, token, opcoesDoCookie())
        .send(sessao);
    },
  );
}
