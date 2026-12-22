import fp from 'fastify-plugin';
import cookie from '@fastify/cookie';
import jwt from '@fastify/jwt';
import type { FastifyReply, FastifyRequest } from 'fastify';
import type { GrantScope, MemberRole, Role } from '@prisma/client';
import { env } from '../env.js';
import { ErroDeAcesso, ErroDeAutenticacao } from '../lib/erros.js';
import { papelAlcanca, type Contexto } from '../lib/contexto.js';
import { criarEspacoPessoal } from '../modules/spaces/espaco-pessoal.js';

export const NOME_DO_COOKIE = 'controle_sessao';

/** Cabeçalho com o espaço ativo. Ausente, vale o espaço padrão do usuário. */
export const CABECALHO_DO_ESPACO = 'x-espaco';

const METODOS_DE_LEITURA = new Set(['GET', 'HEAD', 'OPTIONS']);

/** Conteúdo do token. Só o essencial: o resto se lê do banco, que é a fonte da verdade. */
interface Payload {
  sub: string;
  papel: Role;
}

declare module '@fastify/jwt' {
  interface FastifyJWT {
    payload: Payload;
    user: Payload;
  }
}

declare module 'fastify' {
  interface FastifyRequest {
    /** Preenchido por `requireAuth`. */
    usuario?: { id: string; papel: Role };
    /** Preenchido por `requireAuth`: o espaço ativo e o papel do usuário nele. */
    contexto?: Contexto;
    /**
     * Preenchido por `requireReportAccess`: o escopo que o solicitante pode de fato ver.
     * A consulta do relatório precisa usar este valor, e não o que veio na query.
     */
    escopoDeRelatorio?: GrantScope;
  }

  /**
   * `papel` é o papel mínimo **no espaço** para usar a rota. Sem ele, leitura pede leitor e
   * escrita pede editor — o padrão é o restritivo, e a rota que aceita menos diz que aceita.
   */
  interface FastifyContextConfig {
    papel?: MemberRole;
  }

  interface FastifyInstance {
    requireAuth: (request: FastifyRequest, reply: FastifyReply) => Promise<void>;
    requireAdmin: (request: FastifyRequest, reply: FastifyReply) => Promise<void>;
    requireReportAccess: (request: FastifyRequest, reply: FastifyReply) => Promise<void>;
  }
}

/**
 * O token vai em cookie httpOnly, não em localStorage: script injetado na página não
 * consegue ler cookie httpOnly, e é assim que um XSS deixa de virar roubo de sessão.
 * `sameSite: lax` cobre o CSRF nas requisições que mudam estado. Com front e API em sites
 * diferentes ele não serve: o navegador não envia o cookie nas chamadas entre os dois, e é
 * só para esse caso que `COOKIE_SAMESITE=none` existe.
 */
export function opcoesDoCookie() {
  return {
    httpOnly: true,
    sameSite: env.COOKIE_SAMESITE,
    // `none` é recusado pelo navegador sem `secure`, então ele liga junto.
    secure: env.NODE_ENV === 'production' || env.COOKIE_SAMESITE === 'none',
    path: '/',
    maxAge: env.JWT_EXPIRACAO_SEGUNDOS,
  };
}

/** Um grant PAYABLE cobre um pedido PAYABLE; BOTH cobre qualquer um. */
function escopoCobre(concedido: GrantScope, pedido: GrantScope): boolean {
  return concedido === 'BOTH' || concedido === pedido;
}

export default fp(async (app) => {
  await app.register(cookie, { secret: env.COOKIE_SECRET });
  await app.register(jwt, {
    secret: env.JWT_SECRET,
    cookie: { cookieName: NOME_DO_COOKIE, signed: false },
    sign: { expiresIn: env.JWT_EXPIRACAO_SEGUNDOS },
  });

  app.decorate('requireAuth', async (request: FastifyRequest) => {
    let payload: Payload;

    try {
      payload = await request.jwtVerify<Payload>();
    } catch {
      throw new ErroDeAutenticacao('Sessão ausente ou expirada');
    }

    // O papel é relido do banco a cada requisição em vez de confiar no que está no token.
    // Sem isso, rebaixar ou desativar alguém só teria efeito quando o token expirasse, e
    // até lá a pessoa continuaria entrando como admin.
    const usuario = await app.prisma.user.findUnique({
      where: { id: payload.sub },
      select: { id: true, role: true, active: true, anonymizedAt: true },
    });

    if (!usuario || !usuario.active || usuario.anonymizedAt) {
      throw new ErroDeAutenticacao('Sessão inválida');
    }

    request.usuario = { id: usuario.id, papel: usuario.role };
    request.contexto = await resolverEspaco(request, usuario.id);

    const minimo =
      request.routeOptions.config?.papel ??
      (METODOS_DE_LEITURA.has(request.method) ? 'VIEWER' : 'EDITOR');

    if (!papelAlcanca(request.contexto.papel, minimo)) {
      throw new ErroDeAcesso('Seu papel neste espaço não permite esta ação');
    }
  });

  /**
   * Escolhe o espaço da requisição: o do cabeçalho, quando veio, ou o padrão do usuário.
   *
   * Pedir um espaço do qual não se é membro é 403, e não um silencioso "uso o padrão":
   * cair no padrão faria a tela de uma casa mostrar os dados de outra sem ninguém notar.
   */
  async function resolverEspaco(request: FastifyRequest, userId: string): Promise<Contexto> {
    const pedido = request.headers[CABECALHO_DO_ESPACO];
    const espacoPedido = typeof pedido === 'string' && pedido ? pedido : undefined;

    const usuario = await app.prisma.user.findUniqueOrThrow({
      where: { id: userId },
      select: { id: true, name: true, email: true, defaultSpaceId: true },
    });

    if (espacoPedido) {
      const membro = await app.prisma.member.findUnique({
        where: { spaceId_userId: { spaceId: espacoPedido, userId } },
        select: { role: true },
      });

      if (!membro) {
        throw new ErroDeAcesso('Você não participa deste espaço');
      }

      return {
        userId,
        espacoId: espacoPedido,
        papel: membro.role,
        padrao: espacoPedido === usuario.defaultSpaceId,
      };
    }

    if (usuario.defaultSpaceId) {
      const membro = await app.prisma.member.findUnique({
        where: { spaceId_userId: { spaceId: usuario.defaultSpaceId, userId } },
        select: { role: true },
      });

      if (membro) {
        return { userId, espacoId: usuario.defaultSpaceId, papel: membro.role, padrao: true };
      }
    }

    // Sem padrão válido — saiu do espaço que era o padrão, ou a conta é anterior aos
    // espaços. Adota o primeiro espaço em que está, ou cria um próprio.
    const primeiro = await app.prisma.member.findFirst({
      where: { userId },
      orderBy: { createdAt: 'asc' },
      select: { spaceId: true, role: true },
    });

    if (primeiro) {
      await app.prisma.user.update({
        where: { id: userId },
        data: { defaultSpaceId: primeiro.spaceId },
      });

      return { userId, espacoId: primeiro.spaceId, papel: primeiro.role, padrao: true };
    }

    const { espaco } = await app.prisma.$transaction((tx) => criarEspacoPessoal(tx, usuario));

    return { userId, espacoId: espaco.id, papel: 'OWNER', padrao: true };
  }

  app.decorate('requireAdmin', async (request: FastifyRequest, reply: FastifyReply) => {
    await app.requireAuth(request, reply);

    if (request.usuario?.papel !== 'ADMIN') {
      throw new ErroDeAcesso('Acesso restrito a administradores');
    }
  });

  /**
   * Libera o relatório de outra pessoa apenas quando há consentimento dela.
   *
   * Resolve o escopo efetivo e o guarda em `request.escopoDeRelatorio`. A consulta tem de
   * usar esse valor: filtrar depois de buscar significaria trazer do banco linhas que a
   * pessoa não pode ver, e basta um `select` esquecido para elas vazarem na resposta.
   */
  app.decorate('requireReportAccess', async (request: FastifyRequest, reply: FastifyReply) => {
    await app.requireAuth(request, reply);

    const solicitante = request.usuario!;
    const { ownerId } = request.params as { ownerId?: string };
    const { escopo } = request.query as { escopo?: GrantScope };
    const pedido: GrantScope = escopo ?? 'BOTH';

    if (!ownerId) {
      throw new ErroDeAcesso('Relatório sem dono identificado');
    }

    if (ownerId === solicitante.id || solicitante.papel === 'ADMIN') {
      request.escopoDeRelatorio = pedido;
      return;
    }

    const grant = await app.prisma.reportGrant.findUnique({
      where: { ownerId_granteeUserId: { ownerId, granteeUserId: solicitante.id } },
      select: { scope: true, revokedAt: true, expiresAt: true },
    });

    const ativo = grant && !grant.revokedAt && (!grant.expiresAt || grant.expiresAt > new Date());

    if (!ativo) {
      throw new ErroDeAcesso('Você não tem autorização para ver este relatório');
    }

    if (!escopoCobre(grant.scope, pedido)) {
      throw new ErroDeAcesso('A autorização concedida não cobre este tipo de relatório');
    }

    request.escopoDeRelatorio = grant.scope === 'BOTH' ? pedido : grant.scope;
  });
});
