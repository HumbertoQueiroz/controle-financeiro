import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { limparBanco } from './db.js';
import { criarApp, criarUsuario, logar, type App } from './helpers.js';

let app: App;

beforeEach(async () => {
  await limparBanco();
  app = await criarApp();

  // Rota-sonda: exercita o guard de acesso a relatório sozinho, antes de existir uma tela
  // de relatório. Testar o guard só através da tela faria a falha aparecer como "o
  // relatório está errado" em vez de "a permissão está errada".
  app.get(
    '/sonda/relatorio/:ownerId',
    { preHandler: app.requireReportAccess },
    async (request) => ({ escopo: request.escopoDeRelatorio }),
  );
});

afterEach(() => app.close());

describe('rotas de administração', () => {
  it('nega a um usuário comum e libera ao admin', async () => {
    await criarUsuario(app, { email: 'comum@exemplo.com' });
    await criarUsuario(app, { email: 'chefe@exemplo.com', papel: 'ADMIN' });

    const comum = await logar(app, 'comum@exemplo.com');
    const chefe = await logar(app, 'chefe@exemplo.com');

    expect(
      (await app.inject({ method: 'GET', url: '/usuarios', headers: { cookie: comum } }))
        .statusCode,
    ).toBe(403);
    expect(
      (await app.inject({ method: 'GET', url: '/usuarios', headers: { cookie: chefe } }))
        .statusCode,
    ).toBe(200);
  });

  it('impede o admin de rebaixar ou desativar a própria conta', async () => {
    const { usuario } = await criarUsuario(app, { email: 'chefe@exemplo.com', papel: 'ADMIN' });
    const cookie = await logar(app, 'chefe@exemplo.com');

    // Um admin que se rebaixa pode deixar o sistema sem nenhum admin ativo, e não sobra
    // ninguém com poder de desfazer.
    for (const payload of [{ papel: 'USER' }, { ativo: false }]) {
      const resposta = await app.inject({
        method: 'PATCH',
        url: `/usuarios/${usuario.id}`,
        headers: { cookie },
        payload,
      });

      expect(resposta.statusCode).toBe(422);
    }
  });

  it('exige troca de senha em usuário criado pelo admin', async () => {
    await criarUsuario(app, { email: 'chefe@exemplo.com', papel: 'ADMIN' });
    const cookie = await logar(app, 'chefe@exemplo.com');

    const resposta = await app.inject({
      method: 'POST',
      url: '/usuarios',
      headers: { cookie },
      payload: {
        nome: 'Novo',
        email: 'novo@exemplo.com',
        senha: 'Senha-Provisoria-1!',
        papel: 'USER',
      },
    });

    expect(resposta.statusCode).toBe(201);

    // Senha escolhida por um admin não é senha escolhida pelo dono da conta.
    const criado = await app.prisma.user.findUnique({ where: { email: 'novo@exemplo.com' } });
    expect(criado?.mustChangePassword).toBe(true);
  });
});

describe('acesso ao relatório de outra pessoa', () => {
  it('nega quando não há consentimento', async () => {
    const { usuario: ana } = await criarUsuario(app, { email: 'ana@exemplo.com' });
    await criarUsuario(app, { email: 'bruno@exemplo.com' });
    const bruno = await logar(app, 'bruno@exemplo.com');

    const resposta = await app.inject({
      method: 'GET',
      url: `/sonda/relatorio/${ana.id}`,
      headers: { cookie: bruno },
    });

    expect(resposta.statusCode).toBe(403);
  });

  it('libera o próprio relatório sem precisar de consentimento', async () => {
    const { usuario: ana } = await criarUsuario(app, { email: 'ana@exemplo.com' });
    const cookie = await logar(app, 'ana@exemplo.com');

    const resposta = await app.inject({
      method: 'GET',
      url: `/sonda/relatorio/${ana.id}`,
      headers: { cookie },
    });

    expect(resposta.statusCode).toBe(200);
  });

  it('libera ao admin qualquer relatório', async () => {
    const { usuario: ana } = await criarUsuario(app, { email: 'ana@exemplo.com' });
    await criarUsuario(app, { email: 'chefe@exemplo.com', papel: 'ADMIN' });
    const chefe = await logar(app, 'chefe@exemplo.com');

    const resposta = await app.inject({
      method: 'GET',
      url: `/sonda/relatorio/${ana.id}`,
      headers: { cookie: chefe },
    });

    expect(resposta.statusCode).toBe(200);
  });

  it('respeita o escopo concedido e recusa o que ele não cobre', async () => {
    const { usuario: ana } = await criarUsuario(app, { email: 'ana@exemplo.com' });
    const { usuario: brunoUser } = await criarUsuario(app, { email: 'bruno@exemplo.com' });
    const bruno = await logar(app, 'bruno@exemplo.com');

    await app.prisma.reportGrant.create({
      data: { ownerId: ana.id, granteeUserId: brunoUser.id, scope: 'PAYABLE' },
    });

    const permitido = await app.inject({
      method: 'GET',
      url: `/sonda/relatorio/${ana.id}?escopo=PAYABLE`,
      headers: { cookie: bruno },
    });
    expect(permitido.statusCode).toBe(200);
    expect(permitido.json().escopo).toBe('PAYABLE');

    // Um grant de "a pagar" não pode virar visão de "a receber" só porque o cliente pediu.
    const negado = await app.inject({
      method: 'GET',
      url: `/sonda/relatorio/${ana.id}?escopo=RECEIVABLE`,
      headers: { cookie: bruno },
    });
    expect(negado.statusCode).toBe(403);

    // Nem pode virar "ambos" por omissão do parâmetro: o escopo efetivo continua o concedido.
    const semParametro = await app.inject({
      method: 'GET',
      url: `/sonda/relatorio/${ana.id}`,
      headers: { cookie: bruno },
    });
    expect(semParametro.statusCode).toBe(403);
  });

  it('deixa de liberar assim que o consentimento é revogado', async () => {
    const { usuario: ana } = await criarUsuario(app, { email: 'ana@exemplo.com' });
    const { usuario: brunoUser } = await criarUsuario(app, { email: 'bruno@exemplo.com' });
    const bruno = await logar(app, 'bruno@exemplo.com');

    const grant = await app.prisma.reportGrant.create({
      data: { ownerId: ana.id, granteeUserId: brunoUser.id, scope: 'BOTH' },
    });

    expect(
      (
        await app.inject({
          method: 'GET',
          url: `/sonda/relatorio/${ana.id}`,
          headers: { cookie: bruno },
        })
      ).statusCode,
    ).toBe(200);

    await app.prisma.reportGrant.update({
      where: { id: grant.id },
      data: { revokedAt: new Date() },
    });

    expect(
      (
        await app.inject({
          method: 'GET',
          url: `/sonda/relatorio/${ana.id}`,
          headers: { cookie: bruno },
        })
      ).statusCode,
    ).toBe(403);
  });

  it('deixa de liberar depois da data de expiração', async () => {
    const { usuario: ana } = await criarUsuario(app, { email: 'ana@exemplo.com' });
    const { usuario: brunoUser } = await criarUsuario(app, { email: 'bruno@exemplo.com' });
    const bruno = await logar(app, 'bruno@exemplo.com');

    await app.prisma.reportGrant.create({
      data: {
        ownerId: ana.id,
        granteeUserId: brunoUser.id,
        scope: 'BOTH',
        expiresAt: new Date(Date.now() - 1000),
      },
    });

    expect(
      (
        await app.inject({
          method: 'GET',
          url: `/sonda/relatorio/${ana.id}`,
          headers: { cookie: bruno },
        })
      ).statusCode,
    ).toBe(403);
  });
});

describe('papel no espaço', () => {
  /** Ana dona da casa; Lia entra como leitora, com a ficha dela ali. */
  async function casaComLeitora() {
    const { usuario: ana, espaco: casa } = await criarUsuario(app, { email: 'ana@exemplo.com' });
    const { usuario: lia } = await criarUsuario(app, { email: 'lia@exemplo.com', nome: 'Lia' });
    await app.prisma.member.create({ data: { spaceId: casa.id, userId: lia.id, role: 'VIEWER' } });
    await app.prisma.person.create({
      data: { name: 'Lia', ownerId: ana.id, userId: lia.id, spaceId: casa.id },
    });

    const cookie = await logar(app, 'lia@exemplo.com');
    return { ana, lia, casa, headers: { cookie, 'x-espaco': casa.id } };
  }

  it('a leitora usa as rotas da própria conta dentro da casa', async () => {
    const { headers } = await casaComLeitora();

    // Ser leitora da casa não tira dela a própria conta: senha, LGPD e consentimentos.
    const senha = await app.inject({
      method: 'POST',
      url: '/auth/trocar-senha',
      headers,
      payload: { senhaAtual: 'Senha-De-Teste-123', novaSenha: 'Outra-Senha-Forte-456' },
    });
    expect(senha.statusCode).toBe(200);

    expect((await app.inject({ method: 'GET', url: '/eu/dados', headers })).statusCode).toBe(200);

    const compartilhou = await app.inject({
      method: 'POST',
      url: '/compartilhamentos',
      headers,
      payload: { email: 'bruno@exemplo.com', escopo: 'BOTH' },
    });
    expect(compartilhou.statusCode).toBe(201);

    const convite = compartilhou.json().conviteId;
    expect(
      (await app.inject({ method: 'DELETE', url: `/convites/${convite}`, headers })).statusCode,
    ).toBe(200);

    expect(
      (await app.inject({ method: 'POST', url: '/auth/aceitar-termos', headers })).statusCode,
    ).toBe(200);
  });

  it('a leitora não cadastra pessoa na casa', async () => {
    const { casa, headers } = await casaComLeitora();
    const antes = await app.prisma.person.count({ where: { spaceId: casa.id } });

    const resposta = await app.inject({
      method: 'POST',
      url: '/pessoas',
      headers,
      payload: { nome: 'Visita' },
    });

    expect(resposta.statusCode).toBe(403);
    expect(await app.prisma.person.count({ where: { spaceId: casa.id } })).toBe(antes);
  });

  it('a leitora pode excluir a própria conta', async () => {
    const { lia, headers } = await casaComLeitora();

    expect((await app.inject({ method: 'DELETE', url: '/eu', headers })).statusCode).toBe(200);
    expect(
      (await app.prisma.user.findUniqueOrThrow({ where: { id: lia.id } })).anonymizedAt,
    ).toBeTruthy();
  });

  it('recusa o cabeçalho de um espaço do qual não se é membro', async () => {
    const { espaco: casaDaAna } = await criarUsuario(app, { email: 'ana@exemplo.com' });
    await criarUsuario(app, { email: 'intruso@exemplo.com' });
    const cookie = await logar(app, 'intruso@exemplo.com');
    const headers = { cookie, 'x-espaco': casaDaAna.id };

    // Nem leitura, nem rota pessoal: cair no espaço padrão em silêncio faria a tela de uma
    // casa mostrar os dados de outra.
    for (const pedido of [
      { method: 'GET' as const, url: '/pessoas' },
      { method: 'GET' as const, url: '/auth/eu' },
      { method: 'GET' as const, url: '/eu/dados' },
    ]) {
      expect((await app.inject({ ...pedido, headers })).statusCode).toBe(403);
    }
  });
});
