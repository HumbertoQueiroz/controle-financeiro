import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import {
  cadastroPendenteSchema,
  cadastroSchema,
  confirmacaoDeEmailSchema,
  credenciaisSchema,
  pedidoDeLinkSchema,
  redefinicaoDeSenhaSchema,
  trocaDeSenhaSchema,
  usuarioAutenticadoSchema,
} from '@controle/shared';
import { z } from 'zod';
import { NOME_DO_COOKIE, opcoesDoCookie } from '../../plugins/auth.js';
import * as service from './auth.service.js';
import { rotasDaPessoa } from '../../lib/contexto.js';

export async function authRoutes(app: FastifyInstance) {
  // Rotas da conta da pessoa, e não da casa: qualquer papel no espaço as usa.
  rotasDaPessoa(app);

  const rotas = app.withTypeProvider<ZodTypeProvider>();

  const dadosDaRequisicao = (request: { ip: string; headers: Record<string, unknown> }) => ({
    ip: request.ip,
    userAgent:
      typeof request.headers['user-agent'] === 'string' ? request.headers['user-agent'] : undefined,
  });

  rotas.post(
    '/auth/login',
    {
      preHandler: app.limitarLogin,
      schema: { body: credenciaisSchema, response: { 200: usuarioAutenticadoSchema } },
    },
    async (request, reply) => {
      const usuario = await service.autenticar(app.prisma, request.body);
      const token = app.jwt.sign({ sub: usuario.id, papel: usuario.papel });

      return reply.setCookie(NOME_DO_COOKIE, token, opcoesDoCookie()).send(usuario);
    },
  );

  rotas.post(
    '/auth/cadastro',
    {
      preHandler: app.limitarCadastro,
      schema: { body: cadastroSchema, response: { 201: cadastroPendenteSchema } },
    },
    async (request, reply) => {
      // Sem cookie: a conta só entra depois de abrir o link do e-mail.
      const pendente = await service.cadastrar(
        app.prisma,
        request.body,
        dadosDaRequisicao(request),
        request.log,
      );

      return reply.status(201).send(pendente);
    },
  );

  rotas.post(
    '/auth/confirmar-email',
    { schema: { body: confirmacaoDeEmailSchema, response: { 200: usuarioAutenticadoSchema } } },
    async (request, reply) => {
      const usuario = await service.confirmarEmail(app.prisma, request.body.token);
      const token = app.jwt.sign({ sub: usuario.id, papel: usuario.papel });

      return reply.setCookie(NOME_DO_COOKIE, token, opcoesDoCookie()).send(usuario);
    },
  );

  const respostaNeutra = { 200: z.object({ ok: z.boolean() }) };

  rotas.post(
    '/auth/reenviar-confirmacao',
    {
      preHandler: app.limitarPedidoDeLink,
      schema: { body: pedidoDeLinkSchema, response: respostaNeutra },
    },
    async (request) => {
      await service.reenviarConfirmacao(app.prisma, request.body.email, request.log);
      return { ok: true };
    },
  );

  rotas.post(
    '/auth/esqueci-senha',
    {
      preHandler: app.limitarPedidoDeLink,
      schema: { body: pedidoDeLinkSchema, response: respostaNeutra },
    },
    async (request) => {
      await service.pedirRedefinicao(app.prisma, request.body.email, request.log);
      return { ok: true };
    },
  );

  rotas.post(
    '/auth/redefinir-senha',
    { schema: { body: redefinicaoDeSenhaSchema, response: respostaNeutra } },
    async (request) => {
      await service.redefinirSenha(app.prisma, request.body);
      return { ok: true };
    },
  );

  rotas.post('/auth/logout', async (_request, reply) => {
    // Apagar o cookie com as MESMAS opções com que foi criado. Um path diferente cria um
    // segundo cookie vazio e deixa o original de pé — a pessoa clica em sair e continua logada.
    return reply
      .clearCookie(NOME_DO_COOKIE, { ...opcoesDoCookie(), maxAge: undefined })
      .send({ ok: true });
  });

  rotas.get(
    '/auth/eu',
    { preHandler: app.requireAuth, schema: { response: { 200: usuarioAutenticadoSchema } } },
    async (request) =>
      service.obterSessao(app.prisma, request.usuario!.id, request.contexto?.espacoId),
  );

  rotas.post(
    '/auth/aceitar-termos',
    { preHandler: app.requireAuth, schema: { response: { 200: usuarioAutenticadoSchema } } },
    async (request) =>
      service.aceitarTermos(
        app.prisma,
        request.usuario!.id,
        dadosDaRequisicao(request),
        request.contexto?.espacoId,
      ),
  );

  rotas.patch(
    '/auth/eu',
    {
      preHandler: app.requireAuth,
      schema: {
        body: z.object({ cor: z.string().nullable() }),
        response: { 200: usuarioAutenticadoSchema },
      },
    },
    async (request) =>
      service.atualizarCor(
        app.prisma,
        request.usuario!.id,
        request.body.cor,
        request.contexto?.espacoId,
      ),
  );

  rotas.post(
    '/auth/trocar-senha',
    {
      preHandler: [app.requireAuth, app.limitarTrocaDeSenha],
      schema: { body: trocaDeSenhaSchema, response: { 200: z.object({ ok: z.boolean() }) } },
    },
    async (request) => {
      await service.trocarSenha(app.prisma, request.usuario!.id, request.body);
      return { ok: true };
    },
  );
}
