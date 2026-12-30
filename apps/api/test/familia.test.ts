import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { limparBanco } from './db.js';
import { criarApp, criarUsuario, logar, SENHA_PADRAO, type App } from './helpers.js';

let app: App;

beforeEach(async () => {
  await limparBanco();
  app = await criarApp();
});

afterEach(() => app.close());

type Papel = 'OWNER' | 'EDITOR' | 'COLLABORATOR' | 'VIEWER';

/** Dono com espaço próprio, já logado. */
async function dono(nome = 'Humberto', email = 'humberto@exemplo.com') {
  const criado = await criarUsuario(app, { nome, email });
  const cookie = await logar(app, email);

  return { ...criado, cookie };
}

/**
 * Põe outro usuário no espaço com um papel, direto no banco, com a ficha dele lá dentro.
 * Os testes de convite cobrem o caminho pela API; aqui o que interessa é o que o papel faz.
 */
async function membro(espacoId: string, nome: string, email: string, papel: Papel) {
  const criado = await criarUsuario(app, { nome, email });
  await app.prisma.member.create({
    data: { spaceId: espacoId, userId: criado.usuario.id, role: papel },
  });
  const ficha = await app.prisma.person.create({
    data: {
      name: nome,
      email,
      ownerId: criado.usuario.id,
      userId: criado.usuario.id,
      spaceId: espacoId,
    },
  });
  const cookie = await logar(app, email);

  return { ...criado, ficha, cookie, headers: { cookie, 'x-espaco': espacoId } };
}

function token(url: string) {
  return url.split('/').pop()!;
}

describe('espaço próprio', () => {
  it('todo usuário nasce dono de um espaço só dele', async () => {
    const { cookie } = await dono();

    const resposta = await app.inject({ method: 'GET', url: '/espacos', headers: { cookie } });

    expect(resposta.statusCode).toBe(200);
    expect(resposta.json()).toEqual([
      expect.objectContaining({
        nome: 'Casa de Humberto',
        papel: 'OWNER',
        padrao: true,
        membros: 1,
      }),
    ]);
  });

  it('cria outro espaço sem trocar o padrão', async () => {
    const { cookie } = await dono();

    const criado = await app.inject({
      method: 'POST',
      url: '/espacos',
      headers: { cookie },
      payload: { nome: 'Casa dos pais' },
    });
    expect(criado.statusCode).toBe(201);

    const lista = await app.inject({ method: 'GET', url: '/espacos', headers: { cookie } });
    expect(lista.json()).toHaveLength(2);
    expect(lista.json().find((e: { padrao: boolean }) => e.padrao).nome).toBe('Casa de Humberto');

    // E a ficha do criador existe no espaço novo: sem ela, não lançaria nada lá.
    const pessoas = await app.inject({
      method: 'GET',
      url: '/pessoas',
      headers: { cookie, 'x-espaco': criado.json().id },
    });
    expect(pessoas.statusCode).toBe(200);
  });

  it('recusa abrir espaço do qual não se é membro', async () => {
    const humberto = await dono();
    const ana = await dono('Ana', 'ana@exemplo.com');

    const resposta = await app.inject({
      method: 'GET',
      url: '/pessoas',
      headers: { cookie: ana.cookie, 'x-espaco': humberto.espaco.id },
    });

    expect(resposta.statusCode).toBe(403);
  });
});

describe('convite para a família', () => {
  it('quem não tem conta entra com conta nova, já no espaço da família', async () => {
    const humberto = await dono();

    const convite = await app.inject({
      method: 'POST',
      url: '/familia/convites',
      headers: { cookie: humberto.cookie },
      payload: { email: 'ana@exemplo.com', papel: 'EDITOR' },
    });
    expect(convite.statusCode).toBe(201);
    expect(convite.json().urlDoConvite).toContain('/convite-familia/');

    const t = token(convite.json().urlDoConvite);
    const publico = await app.inject({ method: 'GET', url: `/convite-familia/${t}` });
    expect(publico.json()).toMatchObject({
      espaco: 'Casa de Humberto',
      papel: 'EDITOR',
      jaTemConta: false,
    });

    const aceite = await app.inject({
      method: 'POST',
      url: `/convite-familia/${t}/aceitar`,
      payload: { nome: 'Ana', senha: SENHA_PADRAO, aceitaTermos: true, aceitaPrivacidade: true },
    });
    expect(aceite.statusCode).toBe(200);

    const cookieDaAna = `controle_sessao=${aceite.cookies.find((c) => c.name === 'controle_sessao')!.value}`;
    const espacos = await app.inject({
      method: 'GET',
      url: '/espacos',
      headers: { cookie: cookieDaAna },
    });

    expect(espacos.json()).toHaveLength(2);
    expect(espacos.json().find((e: { padrao: boolean }) => e.padrao)).toMatchObject({
      id: humberto.espaco.id,
      papel: 'EDITOR',
    });

    const familia = await app.inject({
      method: 'GET',
      url: '/familia',
      headers: { cookie: humberto.cookie },
    });
    expect(familia.json().membros.map((m: { nome: string }) => m.nome)).toEqual([
      'Humberto',
      'Ana',
    ]);

    // O link serve uma vez só.
    const deNovo = await app.inject({ method: 'GET', url: `/convite-familia/${t}` });
    expect(deNovo.statusCode).toBe(404);
  });

  it('ligar a pessoa já cadastrada preserva o histórico dela', async () => {
    const humberto = await dono();
    const filho = await app.prisma.person.create({
      data: { name: 'Filho', ownerId: humberto.usuario.id, spaceId: humberto.espaco.id },
    });

    const convite = await app.inject({
      method: 'POST',
      url: '/familia/convites',
      headers: { cookie: humberto.cookie },
      payload: { email: 'filho@exemplo.com', papel: 'VIEWER', pessoaId: filho.id },
    });
    await app.inject({
      method: 'POST',
      url: `/convite-familia/${token(convite.json().urlDoConvite)}/aceitar`,
      payload: { nome: 'Filho', senha: SENHA_PADRAO, aceitaTermos: true, aceitaPrivacidade: true },
    });

    const ligado = await app.prisma.person.findUniqueOrThrow({ where: { id: filho.id } });
    expect(ligado.userId).not.toBeNull();
    expect(
      await app.prisma.person.count({
        where: { spaceId: humberto.espaco.id, userId: ligado.userId },
      }),
    ).toBe(1);
  });

  it('quem já tem conta aceita logado, e só na conta do e-mail convidado', async () => {
    const humberto = await dono();
    const ana = await dono('Ana', 'ana@exemplo.com');
    const bruno = await dono('Bruno', 'bruno@exemplo.com');

    const convite = await app.inject({
      method: 'POST',
      url: '/familia/convites',
      headers: { cookie: humberto.cookie },
      payload: { email: 'ana@exemplo.com', papel: 'COLLABORATOR' },
    });
    const t = token(convite.json().urlDoConvite);

    const outraConta = await app.inject({
      method: 'POST',
      url: `/convite-familia/${t}/entrar`,
      headers: { cookie: bruno.cookie },
    });
    expect(outraConta.statusCode).toBe(403);

    const certa = await app.inject({
      method: 'POST',
      url: `/convite-familia/${t}/entrar`,
      headers: { cookie: ana.cookie },
    });
    expect(certa.statusCode).toBe(200);

    const membroCriado = await app.prisma.member.findUnique({
      where: { spaceId_userId: { spaceId: humberto.espaco.id, userId: ana.usuario.id } },
    });
    expect(membroCriado?.role).toBe('COLLABORATOR');
  });

  it('só o dono convida', async () => {
    const humberto = await dono();
    const ana = await membro(humberto.espaco.id, 'Ana', 'ana@exemplo.com', 'EDITOR');

    const resposta = await app.inject({
      method: 'POST',
      url: '/familia/convites',
      headers: ana.headers,
      payload: { email: 'bruno@exemplo.com', papel: 'VIEWER' },
    });

    expect(resposta.statusCode).toBe(403);
  });
});

describe('membros e papéis', () => {
  it('o espaço nunca fica sem dono', async () => {
    const humberto = await dono();

    const rebaixar = await app.inject({
      method: 'PATCH',
      url: `/familia/membros/${humberto.usuario.id}`,
      headers: { cookie: humberto.cookie },
      payload: { papel: 'EDITOR' },
    });
    expect(rebaixar.statusCode).toBe(422);

    const sair = await app.inject({
      method: 'DELETE',
      url: `/familia/membros/${humberto.usuario.id}`,
      headers: { cookie: humberto.cookie },
    });
    expect(sair.statusCode).toBe(422);
  });

  it('dono promove, e quem sai perde o acesso mas a ficha continua', async () => {
    const humberto = await dono();
    const ana = await membro(humberto.espaco.id, 'Ana', 'ana@exemplo.com', 'VIEWER');

    const promover = await app.inject({
      method: 'PATCH',
      url: `/familia/membros/${ana.usuario.id}`,
      headers: { cookie: humberto.cookie },
      payload: { papel: 'EDITOR' },
    });
    expect(promover.statusCode).toBe(200);

    const sair = await app.inject({
      method: 'DELETE',
      url: `/familia/membros/${ana.usuario.id}`,
      headers: ana.headers,
    });
    expect(sair.statusCode).toBe(200);

    const depois = await app.inject({ method: 'GET', url: '/pessoas', headers: ana.headers });
    expect(depois.statusCode).toBe(403);
    expect(await app.prisma.person.findUnique({ where: { id: ana.ficha.id } })).not.toBeNull();
  });

  it('membro que não é dono não tira outro membro', async () => {
    const humberto = await dono();
    const ana = await membro(humberto.espaco.id, 'Ana', 'ana@exemplo.com', 'EDITOR');
    const bruno = await membro(humberto.espaco.id, 'Bruno', 'bruno@exemplo.com', 'VIEWER');

    const resposta = await app.inject({
      method: 'DELETE',
      url: `/familia/membros/${bruno.usuario.id}`,
      headers: ana.headers,
    });

    expect(resposta.statusCode).toBe(403);
  });
});

describe('privacidade e liberação de visão', () => {
  const hoje = new Date().toISOString().slice(0, 10);

  async function lancar(headers: Record<string, string>, descricao: string, pessoaId?: string) {
    const resposta = await app.inject({
      method: 'POST',
      url: '/lancamentos',
      headers,
      payload: {
        direcao: 'PAYABLE',
        descricao,
        valor: '100.00',
        vencimento: hoje,
        formaDePagamento: 'CASH',
        ...(pessoaId ? { pessoaId } : { contraparte: 'Mercado' }),
      },
    });
    expect(resposta.statusCode).toBe(201);

    return resposta.json();
  }

  async function descricoes(headers: Record<string, string>) {
    const resposta = await app.inject({
      method: 'GET',
      url: '/lancamentos?direcao=PAYABLE&situacao=TODAS',
      headers,
    });

    return resposta.json().map((l: { descricao: string }) => l.descricao);
  }

  it('cada um vê o que lançou, e o dono do espaço não atravessa isso', async () => {
    const humberto = await dono();
    const ana = await membro(humberto.espaco.id, 'Ana', 'ana@exemplo.com', 'EDITOR');

    await lancar(ana.headers, 'Presente surpresa');

    expect(await descricoes(ana.headers)).toContain('Presente surpresa');
    expect(await descricoes({ cookie: humberto.cookie })).not.toContain('Presente surpresa');
  });

  it('a liberação mostra tudo de quem liberou, e desfazer esconde de novo', async () => {
    const humberto = await dono();
    const ana = await membro(humberto.espaco.id, 'Ana', 'ana@exemplo.com', 'EDITOR');
    await lancar(ana.headers, 'Academia');

    const liberar = await app.inject({
      method: 'POST',
      url: '/familia/visao',
      headers: ana.headers,
      payload: { usuarioId: humberto.usuario.id },
    });
    expect(liberar.statusCode).toBe(200);
    expect(await descricoes({ cookie: humberto.cookie })).toContain('Academia');

    const visao = await app.inject({ method: 'GET', url: '/familia/visao', headers: ana.headers });
    expect(visao.json().concedidas).toEqual([{ usuarioId: humberto.usuario.id, nome: 'Humberto' }]);

    await app.inject({
      method: 'DELETE',
      url: `/familia/visao/${humberto.usuario.id}`,
      headers: ana.headers,
    });
    expect(await descricoes({ cookie: humberto.cookie })).not.toContain('Academia');
  });

  it('quem está no lançamento vê, mesmo sem liberação', async () => {
    const humberto = await dono();
    const ana = await membro(humberto.espaco.id, 'Ana', 'ana@exemplo.com', 'VIEWER');

    // Humberto deve à Ana: ela é a credora, então o lançamento é dela também.
    await lancar({ cookie: humberto.cookie }, 'Metade do aluguel', ana.ficha.id);

    const receber = await app.inject({
      method: 'GET',
      url: '/lancamentos?direcao=RECEIVABLE&situacao=TODAS',
      headers: ana.headers,
    });
    expect(receber.json().map((l: { descricao: string }) => l.descricao)).toContain(
      'Metade do aluguel',
    );
  });

  it('leitor não lança', async () => {
    const humberto = await dono();
    const ana = await membro(humberto.espaco.id, 'Ana', 'ana@exemplo.com', 'VIEWER');

    const resposta = await app.inject({
      method: 'POST',
      url: '/lancamentos',
      headers: ana.headers,
      payload: {
        direcao: 'PAYABLE',
        descricao: 'Tentativa',
        valor: '10.00',
        vencimento: hoje,
        formaDePagamento: 'CASH',
        contraparte: 'X',
      },
    });

    expect(resposta.statusCode).toBe(403);
  });
});

describe('solicitações de alteração', () => {
  const hoje = new Date().toISOString().slice(0, 10);

  async function cenario() {
    const humberto = await dono();
    const ana = await membro(humberto.espaco.id, 'Ana', 'ana@exemplo.com', 'COLLABORATOR');
    const filho = await app.prisma.person.create({
      data: { name: 'Filho', ownerId: humberto.usuario.id, spaceId: humberto.espaco.id },
    });

    // Humberto lança que a Ana deve a ele.
    const lancamento = await app.inject({
      method: 'POST',
      url: '/lancamentos',
      headers: { cookie: humberto.cookie },
      payload: {
        direcao: 'RECEIVABLE',
        descricao: 'Lanche',
        valor: '30.00',
        vencimento: hoje,
        formaDePagamento: 'CASH',
        pessoaId: ana.ficha.id,
      },
    });
    expect(lancamento.statusCode).toBe(201);

    return { humberto, ana, filho, lancamentoId: lancamento.json().id as string };
  }

  it('colaborador pede, quem lançou aprova, e a alteração é aplicada', async () => {
    const { humberto, ana, filho, lancamentoId } = await cenario();

    // Colaborador não edita direto.
    const direto = await app.inject({
      method: 'PATCH',
      url: `/lancamentos/${lancamentoId}`,
      headers: ana.headers,
      payload: { pessoaId: filho.id },
    });
    expect(direto.statusCode).toBe(403);

    const pedido = await app.inject({
      method: 'POST',
      url: '/solicitacoes',
      headers: ana.headers,
      payload: {
        lancamentoId,
        mensagem: 'Não fui eu, foi o Filho',
        alteracoes: { pessoaId: filho.id },
      },
    });
    expect(pedido.statusCode).toBe(201);
    expect(pedido.json()).toMatchObject({ minha: true, possoDecidir: false, situacao: 'PENDING' });

    const contagem = await app.inject({
      method: 'GET',
      url: '/solicitacoes/contagem',
      headers: { cookie: humberto.cookie },
    });
    expect(contagem.json()).toEqual({ pendentes: 1 });

    const aprovar = await app.inject({
      method: 'POST',
      url: `/solicitacoes/${pedido.json().id}/aprovar`,
      headers: { cookie: humberto.cookie },
      payload: { observacao: 'Verdade' },
    });
    expect(aprovar.statusCode).toBe(200);
    expect(aprovar.json().situacao).toBe('APPROVED');

    const obrigacao = await app.prisma.obligation.findUniqueOrThrow({
      where: { id: lancamentoId },
    });
    expect(obrigacao.debtorId).toBe(filho.id);
  });

  it('ninguém aprova o próprio pedido, e recusar não altera nada', async () => {
    const { humberto, ana, filho, lancamentoId } = await cenario();

    const pedido = await app.inject({
      method: 'POST',
      url: '/solicitacoes',
      headers: ana.headers,
      payload: { lancamentoId, mensagem: 'Não fui eu', alteracoes: { pessoaId: filho.id } },
    });

    const propria = await app.inject({
      method: 'POST',
      url: `/solicitacoes/${pedido.json().id}/aprovar`,
      headers: ana.headers,
      payload: {},
    });
    expect(propria.statusCode).toBe(403);

    const recusa = await app.inject({
      method: 'POST',
      url: `/solicitacoes/${pedido.json().id}/recusar`,
      headers: { cookie: humberto.cookie },
      payload: { observacao: 'Foi você sim' },
    });
    expect(recusa.json().situacao).toBe('REJECTED');

    const obrigacao = await app.prisma.obligation.findUniqueOrThrow({
      where: { id: lancamentoId },
    });
    expect(obrigacao.debtorId).toBe(ana.ficha.id);
  });

  it('leitor não pede, e ninguém pede sobre o que não vê', async () => {
    const { humberto, lancamentoId } = await cenario();
    const leitor = await membro(humberto.espaco.id, 'Leitor', 'leitor@exemplo.com', 'VIEWER');
    const bruno = await membro(humberto.espaco.id, 'Bruno', 'bruno@exemplo.com', 'COLLABORATOR');

    const doLeitor = await app.inject({
      method: 'POST',
      url: '/solicitacoes',
      headers: leitor.headers,
      payload: { lancamentoId, mensagem: 'Errado', alteracoes: { descricao: 'Outro' } },
    });
    expect(doLeitor.statusCode).toBe(403);

    const deQuemNaoVe = await app.inject({
      method: 'POST',
      url: '/solicitacoes',
      headers: bruno.headers,
      payload: { lancamentoId, mensagem: 'Errado', alteracoes: { descricao: 'Outro' } },
    });
    expect(deQuemNaoVe.statusCode).toBe(404);
  });
});

describe('achados do QA da família (rodada 1)', () => {
  const hoje = new Date().toISOString().slice(0, 10);

  it('só o dono liga uma ficha da casa a uma conta (EXP-001)', async () => {
    const humberto = await dono();
    const ana = await membro(humberto.espaco.id, 'Ana', 'ana@exemplo.com', 'EDITOR');
    const avo = await app.prisma.person.create({
      data: { name: 'Avô', ownerId: humberto.usuario.id, spaceId: humberto.espaco.id },
    });
    await criarUsuario(app, { nome: 'Estranho', email: 'estranho@exemplo.com' });

    // Ligar o avô a qualquer conta entregaria a ela os lançamentos privados do dono com o avô.
    const resposta = await app.inject({
      method: 'POST',
      url: `/pessoas/${avo.id}/vinculo`,
      headers: ana.headers,
      payload: { email: 'estranho@exemplo.com' },
    });

    expect(resposta.statusCode).toBe(403);
    expect(
      (await app.prisma.person.findUniqueOrThrow({ where: { id: avo.id } })).userId,
    ).toBeNull();
  });

  it('não exclui a despesa de grupo cujas obrigações não vê (EXP-003)', async () => {
    const humberto = await dono();
    const ana = await membro(humberto.espaco.id, 'Ana', 'ana@exemplo.com', 'EDITOR');
    const bruno = await app.prisma.person.create({
      data: { name: 'Bruno', ownerId: humberto.usuario.id, spaceId: humberto.espaco.id },
    });

    const grupo = await app.inject({
      method: 'POST',
      url: '/grupos',
      headers: { cookie: humberto.cookie },
      payload: { nome: 'Amigos' },
    });
    const grupoId = grupo.json().id as string;
    await app.inject({
      method: 'POST',
      url: `/grupos/${grupoId}/membros`,
      headers: { cookie: humberto.cookie },
      payload: { pessoaId: bruno.id },
    });
    const role = await app.inject({
      method: 'POST',
      url: `/grupos/${grupoId}/roles`,
      headers: { cookie: humberto.cookie },
      payload: { nome: 'Churrasco', data: hoje },
    });
    const fichaDoHumberto = await app.prisma.person.findFirstOrThrow({
      where: { userId: humberto.usuario.id, spaceId: humberto.espaco.id },
    });
    const criada = await app.inject({
      method: 'POST',
      url: `/roles/${role.json().id}/despesas`,
      headers: { cookie: humberto.cookie },
      payload: {
        descricao: 'Carne',
        valor: '100.00',
        formaDePagamento: 'CASH',
        pagantePessoaId: fichaDoHumberto.id,
      },
    });
    expect(criada.statusCode).toBe(201);

    const resposta = await app.inject({
      method: 'DELETE',
      url: `/despesas/${criada.json().id}`,
      headers: ana.headers,
    });

    expect(resposta.statusCode).toBe(404);
    expect(await app.prisma.obligation.count({ where: { originType: 'GROUP_EXPENSE' } })).toBe(1);
  });

  it('dois donos se rebaixando juntos não deixam a casa sem dono (EXP-004)', async () => {
    const humberto = await dono();
    const ana = await membro(humberto.espaco.id, 'Ana', 'ana@exemplo.com', 'OWNER');

    const respostas = await Promise.all([
      app.inject({
        method: 'PATCH',
        url: `/familia/membros/${humberto.usuario.id}`,
        headers: { cookie: humberto.cookie, 'x-espaco': humberto.espaco.id },
        payload: { papel: 'EDITOR' },
      }),
      app.inject({
        method: 'PATCH',
        url: `/familia/membros/${ana.usuario.id}`,
        headers: ana.headers,
        payload: { papel: 'EDITOR' },
      }),
    ]);

    expect(respostas.map((r) => r.statusCode).sort()).toEqual([200, 422]);
    expect(
      await app.prisma.member.count({ where: { spaceId: humberto.espaco.id, role: 'OWNER' } }),
    ).toBe(1);
  });

  async function pedido() {
    const humberto = await dono();
    const ana = await membro(humberto.espaco.id, 'Ana', 'ana@exemplo.com', 'COLLABORATOR');
    const lancamento = await app.inject({
      method: 'POST',
      url: '/lancamentos',
      headers: { cookie: humberto.cookie },
      payload: {
        direcao: 'RECEIVABLE',
        descricao: 'Lanche',
        valor: '30.00',
        vencimento: hoje,
        formaDePagamento: 'CASH',
        pessoaId: ana.ficha.id,
      },
    });
    const pedir = () =>
      app.inject({
        method: 'POST',
        url: '/solicitacoes',
        headers: ana.headers,
        payload: {
          lancamentoId: lancamento.json().id,
          mensagem: 'Foi 20',
          alteracoes: { valor: '20.00' },
        },
      });

    return { humberto, ana, pedir };
  }

  it('pedidos iguais enviados juntos viram um pedido só (EXP-006)', async () => {
    const { pedir } = await pedido();

    const respostas = await Promise.all([pedir(), pedir(), pedir()]);

    expect(respostas.filter((r) => r.statusCode === 201)).toHaveLength(1);
    expect(await app.prisma.changeRequest.count({ where: { status: 'PENDING' } })).toBe(1);
  });

  it('aprovar e recusar juntos: só uma decisão vale (EXP-005)', async () => {
    const { humberto, pedir } = await pedido();
    const criado = await pedir();
    const id = criado.json().id as string;
    const headers = { cookie: humberto.cookie };

    const respostas = await Promise.all([
      app.inject({ method: 'POST', url: `/solicitacoes/${id}/aprovar`, headers, payload: {} }),
      app.inject({ method: 'POST', url: `/solicitacoes/${id}/recusar`, headers, payload: {} }),
    ]);

    expect(respostas.map((r) => r.statusCode).sort()).toEqual([200, 409]);
  });

  it('pendentes=false lista também as decididas (EXP-007)', async () => {
    const { humberto, ana, pedir } = await pedido();
    const criado = await pedir();
    await app.inject({
      method: 'POST',
      url: `/solicitacoes/${criado.json().id}/recusar`,
      headers: { cookie: humberto.cookie },
      payload: {},
    });

    const todas = await app.inject({
      method: 'GET',
      url: '/solicitacoes?pendentes=false',
      headers: ana.headers,
    });
    const pendentes = await app.inject({
      method: 'GET',
      url: '/solicitacoes?pendentes=true',
      headers: ana.headers,
    });

    expect(todas.json()).toHaveLength(1);
    expect(pendentes.json()).toHaveLength(0);
  });
});

describe('achados do QA da família (rodada 1) — visão é só visão e validação', () => {
  const hoje = new Date().toISOString().slice(0, 10);

  async function lancar(
    headers: Record<string, string>,
    descricao: string,
    extra: Record<string, unknown> = { contraparte: 'Mercado' },
  ) {
    const resposta = await app.inject({
      method: 'POST',
      url: '/lancamentos',
      headers,
      payload: {
        direcao: 'PAYABLE',
        descricao,
        valor: '100.00',
        vencimento: hoje,
        formaDePagamento: 'CASH',
        ...extra,
      },
    });
    expect(resposta.statusCode).toBe(201);

    return resposta.json().id as string;
  }

  async function liberar(headers: Record<string, string>, para: string) {
    const resposta = await app.inject({
      method: 'POST',
      url: '/familia/visao',
      headers,
      payload: { usuarioId: para },
    });
    expect(resposta.statusCode).toBe(200);
  }

  it('o orçamento não conta a dívida de quem liberou a visão como saída minha', async () => {
    const humberto = await dono();
    const ana = await membro(humberto.espaco.id, 'Ana', 'ana@exemplo.com', 'EDITOR');
    const fichaDoHumberto = await app.prisma.person.findFirstOrThrow({
      where: { userId: humberto.usuario.id, spaceId: humberto.espaco.id },
    });

    // A Ana deve R$ 100 ao Humberto — o caso do repasse de cartão — e liberou a visão total.
    await lancar(ana.headers, 'Parte da Ana', { pessoaId: fichaDoHumberto.id });
    await liberar(ana.headers, humberto.usuario.id);

    const orcamento = await app.inject({
      method: 'GET',
      url: `/orcamento?mes=${hoje.slice(0, 7)}`,
      headers: { cookie: humberto.cookie },
    });

    // Antes, a mesma dívida entrava dos dois lados: R$ 100 a receber e R$ 100 de saída.
    expect(orcamento.json().entradas.previsto).toBe('100.00');
    expect(orcamento.json().saidas.previsto).toBe('0.00');
    expect(orcamento.json().saldoPrevisto).toBe('100.00');
  });

  it('compra de fatura repassada a quem liberou a visão não vira conta a pagar minha', async () => {
    const humberto = await dono();
    const ana = await membro(humberto.espaco.id, 'Ana', 'ana@exemplo.com', 'EDITOR');
    const fichaDoHumberto = await app.prisma.person.findFirstOrThrow({
      where: { userId: humberto.usuario.id, spaceId: humberto.espaco.id },
    });

    // A cota de cartão da Ana com o Humberto, como o rateio da fatura grava.
    await app.prisma.obligation.create({
      data: {
        description: 'Supermercado',
        amount: '83.88',
        dueDate: new Date(`${hoje}T12:00:00Z`),
        debtorId: ana.ficha.id,
        creditorId: fichaDoHumberto.id,
        originType: 'CARD_ENTRY',
        originId: 'cota-de-teste',
        paymentMethod: 'CREDIT_CARD',
      },
    });
    await liberar(ana.headers, humberto.usuario.id);

    const pagar = await app.inject({
      method: 'GET',
      url: '/lancamentos?direcao=PAYABLE&situacao=TODAS',
      headers: { cookie: humberto.cookie },
    });
    expect(pagar.json().map((l: { descricao: string }) => l.descricao)).not.toContain(
      'Supermercado',
    );

    // Para a Ana, que deve, continua sendo conta a pagar.
    const daAna = await app.inject({
      method: 'GET',
      url: '/lancamentos?direcao=PAYABLE&situacao=TODAS',
      headers: ana.headers,
    });
    expect(daAna.json().map((l: { descricao: string }) => l.descricao)).toContain('Supermercado');
  });

  it('a liberação de visão não deixa editar, excluir nem dar baixa (EXP-008)', async () => {
    const humberto = await dono();
    const ana = await membro(humberto.espaco.id, 'Ana', 'ana@exemplo.com', 'EDITOR');
    const id = await lancar({ cookie: humberto.cookie }, 'Conta de luz');
    await liberar({ cookie: humberto.cookie }, ana.usuario.id);

    const lista = await app.inject({
      method: 'GET',
      url: '/lancamentos?direcao=PAYABLE&situacao=TODAS',
      headers: ana.headers,
    });
    const visto = lista.json().find((l: { id: string }) => l.id === id);
    expect(visto).toMatchObject({ somenteLeitura: true });

    const editar = await app.inject({
      method: 'PATCH',
      url: `/lancamentos/${id}`,
      headers: ana.headers,
      payload: { valor: '1.00' },
    });
    const baixa = await app.inject({
      method: 'POST',
      url: `/lancamentos/${id}/baixa`,
      headers: ana.headers,
      payload: { dataDaBaixa: hoje },
    });
    const excluir = await app.inject({
      method: 'DELETE',
      url: `/lancamentos/${id}`,
      headers: ana.headers,
    });

    expect([editar.statusCode, baixa.statusCode, excluir.statusCode]).toEqual([404, 404, 404]);
    const obrigacao = await app.prisma.obligation.findUniqueOrThrow({ where: { id } });
    expect(obrigacao.amount.toString()).toBe('100');
    expect(obrigacao.status).toBe('OPEN');

    // Quem lançou continua editando, e vê o próprio lançamento como alterável.
    const doDono = await app.inject({
      method: 'PATCH',
      url: `/lancamentos/${id}`,
      headers: { cookie: humberto.cookie },
      payload: { valor: '90.00' },
    });
    expect(doDono.statusCode).toBe(200);
    expect(doDono.json().somenteLeitura).toBe(false);
  });

  it('a liberação de visão não deixa mexer no cartão de quem liberou (EXP-008)', async () => {
    const humberto = await dono();
    const ana = await membro(humberto.espaco.id, 'Ana', 'ana@exemplo.com', 'EDITOR');
    const cartao = await app.inject({
      method: 'POST',
      url: '/cartoes',
      headers: { cookie: humberto.cookie },
      payload: { nome: 'Nubank', diaDeFechamento: 30, diaDeVencimento: 10 },
    });
    expect(cartao.statusCode).toBe(201);
    await liberar({ cookie: humberto.cookie }, ana.usuario.id);

    const lista = await app.inject({ method: 'GET', url: '/cartoes', headers: ana.headers });
    expect(lista.json().map((c: { nome: string }) => c.nome)).toContain('Nubank');

    const editar = await app.inject({
      method: 'PATCH',
      url: `/cartoes/${cartao.json().id}`,
      headers: ana.headers,
      payload: { nome: 'Meu agora' },
    });
    expect(editar.statusCode).toBe(404);
  });

  it('quem saiu da casa vê, mas não edita o lançamento em que aparece (EXP-002)', async () => {
    const humberto = await dono();
    const ana = await membro(humberto.espaco.id, 'Ana', 'ana@exemplo.com', 'VIEWER');

    const sair = await app.inject({
      method: 'DELETE',
      url: `/familia/membros/${ana.usuario.id}`,
      headers: { cookie: humberto.cookie },
    });
    expect(sair.statusCode).toBe(200);

    // Lançado depois da saída: a Ana deve ao Humberto.
    const id = await lancar({ cookie: humberto.cookie }, 'Depois da saída', {
      direcao: 'RECEIVABLE',
      pessoaId: ana.ficha.id,
    });

    // Sem `x-espaco`: a Ana cai na casa padrão dela, onde aparecem as fichas de fora.
    const lista = await app.inject({
      method: 'GET',
      url: '/lancamentos?direcao=PAYABLE&situacao=TODAS',
      headers: { cookie: ana.cookie },
    });
    expect(lista.json().find((l: { id: string }) => l.id === id)).toMatchObject({
      somenteLeitura: true,
      podeDeclararPagamento: true,
    });

    const editar = await app.inject({
      method: 'PATCH',
      url: `/lancamentos/${id}`,
      headers: { cookie: ana.cookie },
      payload: { valor: '0.01' },
    });
    const excluir = await app.inject({
      method: 'DELETE',
      url: `/lancamentos/${id}`,
      headers: { cookie: ana.cookie },
    });
    expect([editar.statusCode, excluir.statusCode]).toEqual([404, 404]);

    // Declarar que pagou continua possível para quem deve, mas não abate nada: o pagamento
    // espera a confirmação do Humberto.
    const declarar = await app.inject({
      method: 'POST',
      url: `/lancamentos/${id}/baixa`,
      headers: { cookie: ana.cookie },
      payload: { dataDaBaixa: hoje },
    });
    expect(declarar.statusCode).toBe(200);
    expect(declarar.json().pagamentos[0].confirmado).toBe(false);

    const obrigacao = await app.prisma.obligation.findUniqueOrThrow({ where: { id } });
    expect(obrigacao.amount.toString()).toBe('100');
    expect(obrigacao.status).toBe('OPEN');
  });

  it('o dono que só vê pela liberação não decide o pedido; quem lançou decide (EXP-008)', async () => {
    const humberto = await dono();
    const ana = await membro(humberto.espaco.id, 'Ana', 'ana@exemplo.com', 'EDITOR');
    const bruno = await membro(humberto.espaco.id, 'Bruno', 'bruno@exemplo.com', 'COLLABORATOR');
    const id = await lancar(ana.headers, 'Mercado da Ana');
    await liberar(ana.headers, humberto.usuario.id);
    await liberar(ana.headers, bruno.usuario.id);

    const pedido = await app.inject({
      method: 'POST',
      url: '/solicitacoes',
      headers: bruno.headers,
      payload: { lancamentoId: id, mensagem: 'Foi 80', alteracoes: { valor: '80.00' } },
    });
    expect(pedido.statusCode).toBe(201);

    const doDono = await app.inject({
      method: 'POST',
      url: `/solicitacoes/${pedido.json().id}/aprovar`,
      headers: { cookie: humberto.cookie },
      payload: {},
    });
    expect(doDono.statusCode).toBe(403);

    const daAna = await app.inject({
      method: 'POST',
      url: `/solicitacoes/${pedido.json().id}/aprovar`,
      headers: ana.headers,
      payload: {},
    });
    expect(daAna.statusCode).toBe(200);
    const obrigacao = await app.prisma.obligation.findUniqueOrThrow({ where: { id } });
    expect(obrigacao.amount.toString()).toBe('80');
  });

  it('a recusa de validação diz a frase e o campo (INI-001)', async () => {
    const humberto = await dono();

    const resposta = await app.inject({
      method: 'POST',
      url: '/espacos',
      headers: { cookie: humberto.cookie },
      payload: { nome: 'x'.repeat(61) },
    });

    expect(resposta.statusCode).toBe(400);
    expect(resposta.json()).toMatchObject({
      codigo: 'DADOS_INVALIDOS',
      mensagem: 'Use até 60 caracteres',
      campo: 'nome',
      campos: [{ campo: 'nome', mensagem: 'Use até 60 caracteres' }],
    });

    // O que o schema não nomeou sai em português, sem repetir o valor enviado.
    const semNome = await app.inject({
      method: 'POST',
      url: '/espacos',
      headers: { cookie: humberto.cookie },
      payload: {},
    });
    expect(semNome.json()).toMatchObject({ mensagem: 'Campo obrigatório', campo: 'nome' });
  });

  it('nome só de caracteres invisíveis é recusado (INI-002)', async () => {
    const humberto = await dono();

    const casa = await app.inject({
      method: 'POST',
      url: '/espacos',
      headers: { cookie: humberto.cookie },
      payload: { nome: '\u200b\u200c\u200d\ufeff\u00a0' },
    });
    expect(casa.statusCode).toBe(400);
    expect(casa.json().mensagem).toBe('Informe o nome');

    const pessoa = await app.inject({
      method: 'POST',
      url: '/pessoas',
      headers: { cookie: humberto.cookie },
      payload: { nome: '\u200b\u200b\u200b' },
    });
    expect(pessoa.statusCode).toBe(400);
  });

  it('o caractere nulo é removido em vez de virar erro interno (INI-003)', async () => {
    const humberto = await dono();

    const casa = await app.inject({
      method: 'POST',
      url: '/espacos',
      headers: { cookie: humberto.cookie },
      payload: { nome: 'Casa\u0000 da praia' },
    });
    expect(casa.statusCode).toBe(201);
    expect(casa.json().nome).toBe('Casa da praia');

    const lancamento = await app.inject({
      method: 'POST',
      url: '/lancamentos',
      headers: { cookie: humberto.cookie },
      payload: {
        direcao: 'PAYABLE',
        descricao: 'Luz\u0000',
        valor: '10.00',
        vencimento: hoje,
        formaDePagamento: 'CASH',
        contraparte: 'Energisa',
      },
    });
    expect(lancamento.statusCode).toBe(201);
    expect(lancamento.json().descricao).toBe('Luz');
  });

  it('convidar de novo o mesmo e-mail substitui o convite pendente (INI-012 / INI-010)', async () => {
    const humberto = await dono();
    const convidar = (papel: Papel) =>
      app.inject({
        method: 'POST',
        url: '/familia/convites',
        headers: { cookie: humberto.cookie },
        payload: { email: 'ana@exemplo.com', papel },
      });

    const primeiro = await convidar('EDITOR');
    const segundo = await convidar('VIEWER');
    expect([primeiro.statusCode, segundo.statusCode]).toEqual([201, 201]);

    const antigo = await app.inject({
      method: 'GET',
      url: `/convite-familia/${token(primeiro.json().urlDoConvite)}`,
    });
    expect(antigo.statusCode).toBe(404);
    expect(
      await app.prisma.spaceInvite.findMany({
        where: { status: 'PENDING' },
        select: { role: true },
      }),
    ).toEqual([{ role: 'VIEWER' }]);

    // Duplo clique: os dois envios juntos deixam um convite só valendo.
    await Promise.all([convidar('EDITOR'), convidar('EDITOR')]);
    expect(await app.prisma.spaceInvite.count({ where: { status: 'PENDING' } })).toBe(1);
  });

  it('valor maior que o banco comporta é recusado no pedido (INI-020)', async () => {
    const humberto = await dono();
    const ana = await membro(humberto.espaco.id, 'Ana', 'ana@exemplo.com', 'COLLABORATOR');
    const id = await lancar({ cookie: humberto.cookie }, 'Lanche', {
      direcao: 'RECEIVABLE',
      pessoaId: ana.ficha.id,
    });

    const pedido = await app.inject({
      method: 'POST',
      url: '/solicitacoes',
      headers: ana.headers,
      payload: {
        lancamentoId: id,
        mensagem: 'Valor errado',
        alteracoes: { valor: '9'.repeat(30) },
      },
    });

    expect(pedido.statusCode).toBe(400);
    expect(pedido.json()).toMatchObject({
      mensagem: 'Use um valor de até R$ 999.999.999.999,99',
      campo: 'alteracoes.valor',
    });
  });

  it('WhatsApp só com letras é recusado, e não vira "sem telefone" (INI-015)', async () => {
    const humberto = await dono();

    const resposta = await app.inject({
      method: 'POST',
      url: '/familia/convites',
      headers: { cookie: humberto.cookie },
      payload: { email: 'ana@exemplo.com', papel: 'VIEWER', telefone: 'abc' },
    });

    expect(resposta.statusCode).toBe(400);
    expect(resposta.json()).toMatchObject({ campo: 'telefone' });
  });

  it('data que não existe no calendário é recusada (INI-021)', async () => {
    const humberto = await dono();

    const resposta = await app.inject({
      method: 'POST',
      url: '/lancamentos',
      headers: { cookie: humberto.cookie },
      payload: {
        direcao: 'PAYABLE',
        descricao: 'Aluguel',
        valor: '10.00',
        vencimento: '2026-02-31',
        formaDePagamento: 'CASH',
        contraparte: 'Imobiliária',
      },
    });

    expect(resposta.statusCode).toBe(400);
    expect(resposta.json()).toMatchObject({ mensagem: 'Data inválida', campo: 'vencimento' });
  });
});

describe('achados do QA da família (rodada 2)', () => {
  const hoje = new Date().toISOString().slice(0, 10);
  const periodo = hoje.slice(0, 7);

  /**
   * Humberto (dono) e Ana (editora) num grupo com a Tia e o Amigo, que não têm conta.
   * O grupo e o rolê são da casa; as despesas, de quem está nelas.
   */
  async function grupoDaCasa() {
    const humberto = await dono();
    const ana = await membro(humberto.espaco.id, 'Ana', 'ana@exemplo.com', 'EDITOR');
    const semConta = (nome: string) =>
      app.prisma.person.create({
        data: { name: nome, ownerId: humberto.usuario.id, spaceId: humberto.espaco.id },
      });
    const tia = await semConta('Tia');
    const amigo = await semConta('Amigo');
    const fichaDoHumberto = await app.prisma.person.findFirstOrThrow({
      where: { userId: humberto.usuario.id, spaceId: humberto.espaco.id },
    });

    const grupo = await app.inject({
      method: 'POST',
      url: '/grupos',
      headers: { cookie: humberto.cookie },
      payload: { nome: 'Família' },
    });
    const grupoId = grupo.json().id as string;

    for (const pessoaId of [ana.ficha.id, tia.id, amigo.id]) {
      await app.inject({
        method: 'POST',
        url: `/grupos/${grupoId}/membros`,
        headers: { cookie: humberto.cookie },
        payload: { pessoaId },
      });
    }

    const role = await app.inject({
      method: 'POST',
      url: `/grupos/${grupoId}/roles`,
      headers: { cookie: humberto.cookie },
      payload: { nome: 'Almoço', data: hoje },
    });

    const despesa = (
      headers: Record<string, string>,
      descricao: string,
      valor: string,
      pagantePessoaId: string,
      participantes: string[],
    ) =>
      app.inject({
        method: 'POST',
        url: `/roles/${role.json().id}/despesas`,
        headers,
        payload: { descricao, valor, formaDePagamento: 'CASH', pagantePessoaId, participantes },
      });

    const fechar = (headers: Record<string, string>) =>
      app.inject({
        method: 'POST',
        url: `/grupos/${grupoId}/fechamento`,
        headers,
        payload: { periodo },
      });

    return { humberto, ana, tia, amigo, fichaDoHumberto, grupoId, despesa, fechar };
  }

  async function obrigacaoDaDespesa(despesaId: string) {
    const cotas = await app.prisma.expenseShare.findMany({
      where: { expenseId: despesaId },
      select: { id: true },
    });

    return app.prisma.obligation.findFirstOrThrow({
      where: { originType: 'GROUP_EXPENSE', originId: { in: cotas.map((cota) => cota.id) } },
      include: { payments: true },
    });
  }

  it('fechar o período quita só o que é de quem fecha (EXP-009)', async () => {
    const c = await grupoDaCasa();
    const h = { cookie: c.humberto.cookie };

    // Privada do Humberto: a Tia deve 150 a ele. A Ana não está nela.
    const doHumberto = await c.despesa(h, 'Mercado', '300.00', c.fichaDoHumberto.id, [
      c.fichaDoHumberto.id,
      c.tia.id,
    ]);
    // Da Ana: a Tia deve 30 a ela.
    const daAna = await c.despesa(c.ana.headers, 'Padaria', '60.00', c.ana.ficha.id, [
      c.ana.ficha.id,
      c.tia.id,
    ]);
    expect([doHumberto.statusCode, daAna.statusCode]).toEqual([201, 201]);

    const previa = await app.inject({
      method: 'GET',
      url: `/grupos/${c.grupoId}/fechamento?periodo=${periodo}`,
      headers: c.ana.headers,
    });
    expect(previa.json()).toMatchObject({ obrigacoesSuas: 1, obrigacoesEmAberto: 2 });

    const pelaAna = await c.fechar(c.ana.headers);
    expect(pelaAna.statusCode).toBe(201);
    expect(pelaAna.json()).toMatchObject({
      fechado: false,
      fechadoEm: null,
      obrigacoesQuitadas: 1,
      obrigacoesEmAberto: 1,
    });

    // A do Humberto continua aberta e sem pagamento; a da Ana foi quitada por um acerto.
    const daTiaAoHumberto = await obrigacaoDaDespesa(doHumberto.json().id);
    expect(daTiaAoHumberto.status).toBe('OPEN');
    expect(daTiaAoHumberto.payments).toHaveLength(0);
    const daTiaAAna = await obrigacaoDaDespesa(daAna.json().id);
    expect(daTiaAAna.status).toBe('SETTLED');
    expect(daTiaAAna.payments).toMatchObject([{ confirmed: true, adjustment: true }]);

    // Fechar de novo sem nada seu em aberto é recusado.
    expect((await c.fechar(c.ana.headers)).statusCode).toBe(422);

    const peloHumberto = await c.fechar(h);
    expect(peloHumberto.json()).toMatchObject({ fechado: true, obrigacoesEmAberto: 0 });
    expect((await c.fechar(h)).statusCode).toBe(422);
  });

  it('a quitação do fechamento vira pagamento e pode ser estornada (EXP-009)', async () => {
    const c = await grupoDaCasa();
    const h = { cookie: c.humberto.cookie };
    const criada = await c.despesa(h, 'Mercado', '300.00', c.fichaDoHumberto.id, [
      c.fichaDoHumberto.id,
      c.tia.id,
    ]);
    expect((await c.fechar(h)).statusCode).toBe(201);

    const { id } = await obrigacaoDaDespesa(criada.json().id);
    const estorno = await app.inject({
      method: 'DELETE',
      url: `/lancamentos/${id}/baixa`,
      headers: h,
    });

    expect(estorno.statusCode).toBe(200);
    expect(estorno.json()).toMatchObject({ status: 'OPEN', valorLiquidado: '0' });
  });

  it('quem deve, ao fechar, declara; quem recebe, ao fechar, confirma (EXP-009)', async () => {
    const c = await grupoDaCasa();
    const criada = await c.despesa(
      { cookie: c.humberto.cookie },
      'Mercado',
      '100.00',
      c.fichaDoHumberto.id,
      [c.fichaDoHumberto.id, c.ana.ficha.id],
    );

    // A Ana deve ao Humberto: o acerto dela nasce pendente e não abate nada.
    expect((await c.fechar(c.ana.headers)).json()).toMatchObject({ fechado: false });
    let obrigacao = await obrigacaoDaDespesa(criada.json().id);
    expect(obrigacao.status).toBe('OPEN');
    expect(obrigacao.payments).toMatchObject([{ confirmed: false }]);

    expect((await c.fechar({ cookie: c.humberto.cookie })).json()).toMatchObject({
      fechado: true,
    });
    obrigacao = await obrigacaoDaDespesa(criada.json().id);
    expect(obrigacao.status).toBe('SETTLED');
    expect(obrigacao.payments).toMatchObject([{ confirmed: true }]);
  });

  it('só lança despesa de grupo quem paga ou participa dela (EXP-010)', async () => {
    const c = await grupoDaCasa();

    const imposta = await c.despesa(c.ana.headers, 'Imposta', '500.00', c.tia.id, [
      c.fichaDoHumberto.id,
    ]);
    expect(imposta.statusCode).toBe(422);

    const aReceberDoDono = await c.despesa(
      c.ana.headers,
      'Imposta',
      '40.00',
      c.fichaDoHumberto.id,
      [c.tia.id],
    );
    expect(aReceberDoDono.statusCode).toBe(422);
    expect(await app.prisma.obligation.count({ where: { originType: 'GROUP_EXPENSE' } })).toBe(0);

    const comElaDentro = await c.despesa(c.ana.headers, 'Pizza', '60.00', c.tia.id, [
      c.ana.ficha.id,
      c.tia.id,
    ]);
    expect(comElaDentro.statusCode).toBe(201);
  });

  it('quem lançou exclui a despesa paga por amigo sem conta, e só ele (EXP-011)', async () => {
    const c = await grupoDaCasa();
    const criada = await c.despesa(c.ana.headers, 'Sorvete', '90.00', c.amigo.id, [
      c.ana.ficha.id,
      c.tia.id,
      c.amigo.id,
    ]);
    expect(criada.statusCode).toBe(201);

    const peloDono = await app.inject({
      method: 'DELETE',
      url: `/despesas/${criada.json().id}`,
      headers: { cookie: c.humberto.cookie },
    });
    expect(peloDono.statusCode).toBe(404);

    const pelaAutora = await app.inject({
      method: 'DELETE',
      url: `/despesas/${criada.json().id}`,
      headers: c.ana.headers,
    });
    expect(pelaAutora.statusCode).toBe(200);
    expect(await app.prisma.obligation.count({ where: { originType: 'GROUP_EXPENSE' } })).toBe(0);
  });

  it('despesa sem autor gravado: exclui quem está nela e em toda obrigação com outra conta (EXP-011)', async () => {
    const c = await grupoDaCasa();
    const criada = await c.despesa(c.ana.headers, 'Sorvete', '90.00', c.amigo.id, [
      c.ana.ficha.id,
      c.tia.id,
      c.amigo.id,
    ]);
    // Como as despesas anteriores à migration.
    await app.prisma.groupExpense.update({
      where: { id: criada.json().id },
      data: { createdByUserId: null },
    });

    const peloDono = await app.inject({
      method: 'DELETE',
      url: `/despesas/${criada.json().id}`,
      headers: { cookie: c.humberto.cookie },
    });
    expect(peloDono.statusCode).toBe(404);

    // A Ana está nela e na única obrigação com conta; a da Tia com o Amigo não é de ninguém.
    const pelaAna = await app.inject({
      method: 'DELETE',
      url: `/despesas/${criada.json().id}`,
      headers: c.ana.headers,
    });
    expect(pelaAna.statusCode).toBe(200);
  });

  it('não abre pedido de alteração que ninguém da casa pode decidir (EXP-012)', async () => {
    const humberto = await dono();
    const amigo = await dono('Amigo', 'amigo@exemplo.com');
    const fichaDoAmigo = await app.prisma.person.create({
      data: {
        name: 'Amigo',
        ownerId: humberto.usuario.id,
        spaceId: humberto.espaco.id,
        userId: amigo.usuario.id,
      },
    });

    const lancado = await app.inject({
      method: 'POST',
      url: '/lancamentos',
      headers: { cookie: humberto.cookie },
      payload: {
        direcao: 'PAYABLE',
        descricao: 'Devo ao amigo',
        valor: '80.00',
        vencimento: hoje,
        formaDePagamento: 'CASH',
        pessoaId: fichaDoAmigo.id,
      },
    });
    const id = lancado.json().id as string;

    // O amigo vê na casa dele, mas ninguém de lá está no lançamento.
    const lista = await app.inject({
      method: 'GET',
      url: '/lancamentos?direcao=RECEIVABLE&situacao=TODAS',
      headers: { cookie: amigo.cookie },
    });
    expect(lista.json().find((l: { id: string }) => l.id === id)).toMatchObject({
      somenteLeitura: true,
      podePedirAlteracao: false,
    });

    const pedido = await app.inject({
      method: 'POST',
      url: '/solicitacoes',
      headers: { cookie: amigo.cookie },
      payload: { lancamentoId: id, mensagem: 'O valor era 70', alteracoes: { valor: '70.00' } },
    });
    expect(pedido.statusCode).toBe(422);
    expect(await app.prisma.changeRequest.count()).toBe(0);
  });

  it('dentro da casa, o colaborador vê que pode pedir alteração (EXP-012)', async () => {
    const humberto = await dono();
    const ana = await membro(humberto.espaco.id, 'Ana', 'ana@exemplo.com', 'COLLABORATOR');
    await app.inject({
      method: 'POST',
      url: '/lancamentos',
      headers: { cookie: humberto.cookie },
      payload: {
        direcao: 'RECEIVABLE',
        descricao: 'Lanche',
        valor: '30.00',
        vencimento: hoje,
        formaDePagamento: 'CASH',
        pessoaId: ana.ficha.id,
      },
    });

    const lista = await app.inject({
      method: 'GET',
      url: '/lancamentos?direcao=PAYABLE&situacao=TODAS',
      headers: ana.headers,
    });
    expect(lista.json()[0]).toMatchObject({ podePedirAlteracao: true });
  });

  it('quem declarou de fora da casa remove a própria declaração enquanto pendente (EXP-013)', async () => {
    const humberto = await dono();
    const ana = await membro(humberto.espaco.id, 'Ana', 'ana@exemplo.com', 'VIEWER');
    await app.inject({
      method: 'DELETE',
      url: `/familia/membros/${ana.usuario.id}`,
      headers: { cookie: humberto.cookie },
    });
    const lancado = await app.inject({
      method: 'POST',
      url: '/lancamentos',
      headers: { cookie: humberto.cookie },
      payload: {
        direcao: 'RECEIVABLE',
        descricao: 'Empréstimo',
        valor: '150.00',
        vencimento: hoje,
        formaDePagamento: 'CASH',
        pessoaId: ana.ficha.id,
      },
    });
    const id = lancado.json().id as string;
    const daAna = { cookie: ana.cookie };
    const declarar = () =>
      app.inject({
        method: 'POST',
        url: `/lancamentos/${id}/baixa`,
        headers: daAna,
        payload: { dataDaBaixa: hoje, valorPago: '15.00' },
      });

    const errada = await declarar();
    expect(errada.json().pagamentos[0]).toMatchObject({ confirmado: false, podeRemover: true });

    const removida = await app.inject({
      method: 'DELETE',
      url: `/lancamentos/${id}/pagamentos/${errada.json().pagamentos[0].id}`,
      headers: daAna,
    });
    expect(removida.statusCode).toBe(200);
    expect(removida.json().pagamentos).toHaveLength(0);

    // Depois de confirmada, só quem recebe desfaz.
    const certa = await declarar();
    const pagamentoId = certa.json().pagamentos[0].id as string;
    const confirmar = await app.inject({
      method: 'POST',
      url: `/lancamentos/${id}/pagamentos/${pagamentoId}/confirmar`,
      headers: { cookie: humberto.cookie },
    });
    expect(confirmar.statusCode).toBe(200);

    const lista = await app.inject({
      method: 'GET',
      url: '/lancamentos?direcao=PAYABLE&situacao=TODAS',
      headers: daAna,
    });
    expect(lista.json().find((l: { id: string }) => l.id === id).pagamentos[0]).toMatchObject({
      confirmado: true,
      podeRemover: false,
    });

    const remover = await app.inject({
      method: 'DELETE',
      url: `/lancamentos/${id}/pagamentos/${pagamentoId}`,
      headers: daAna,
    });
    const estornar = await app.inject({
      method: 'DELETE',
      url: `/lancamentos/${id}/baixa`,
      headers: daAna,
    });
    expect([remover.statusCode, estornar.statusCode]).toEqual([422, 422]);

    const peloCredor = await app.inject({
      method: 'DELETE',
      url: `/lancamentos/${id}/baixa`,
      headers: { cookie: humberto.cookie },
    });
    expect(peloCredor.statusCode).toBe(200);
  });

  it('abrir um mês com a visão liberada não gera parcelas de quem liberou (EXP-014)', async () => {
    const humberto = await dono();
    const ana = await membro(humberto.espaco.id, 'Ana', 'ana@exemplo.com', 'EDITOR');
    const recorrencia = await app.inject({
      method: 'POST',
      url: '/recorrencias',
      headers: { cookie: humberto.cookie },
      payload: {
        direcao: 'PAYABLE',
        descricao: 'Aluguel',
        valor: '1500.00',
        diaDoVencimento: 10,
        formaDePagamento: 'CASH',
        contraparte: 'Imobiliária',
        inicioEm: '2031-01',
      },
    });
    expect(recorrencia.statusCode).toBe(201);
    await app.inject({
      method: 'POST',
      url: '/familia/visao',
      headers: { cookie: humberto.cookie },
      payload: { usuarioId: ana.usuario.id },
    });

    const abrir = (headers: Record<string, string>) =>
      app.inject({
        method: 'GET',
        url: '/lancamentos?direcao=PAYABLE&situacao=TODAS&mes=2031-07',
        headers,
      });
    const parcelas = () =>
      app.prisma.obligation.count({ where: { recurrenceId: recorrencia.json().id } });

    expect((await abrir(ana.headers)).statusCode).toBe(200);
    expect(await parcelas()).toBe(0);

    // Quando o autor abre, a parcela nasce, e quem tem a visão passa a vê-la.
    await abrir({ cookie: humberto.cookie });
    expect(await parcelas()).toBe(1);
    expect((await abrir(ana.headers)).json()).toHaveLength(1);
  });

  // -------------------------------------------------------------------------------------
  // Rodada 3
  // -------------------------------------------------------------------------------------

  async function previaDe(c: Awaited<ReturnType<typeof grupoDaCasa>>, headers: object) {
    return app.inject({
      method: 'GET',
      url: `/grupos/${c.grupoId}/fechamento?periodo=${periodo}`,
      headers: headers as Record<string, string>,
    });
  }

  it('dois fechamentos simultâneos de membros diferentes geram um acerto por obrigação (EXP-015)', async () => {
    const c = await grupoDaCasa();
    const h = { cookie: c.humberto.cookie };
    const criada = await c.despesa(h, 'Mercado', '100.00', c.fichaDoHumberto.id, [
      c.fichaDoHumberto.id,
      c.ana.ficha.id,
    ]);

    await Promise.all([c.fechar(h), c.fechar(c.ana.headers)]);

    const obrigacao = await obrigacaoDaDespesa(criada.json().id);
    expect(obrigacao.payments).toHaveLength(1);
    expect(obrigacao.status).toBe('SETTLED');
  });

  it('duplo clique em fechar não quita em dobro (EXP-015 / INI-002)', async () => {
    const c = await grupoDaCasa();
    const h = { cookie: c.humberto.cookie };
    const criada = await c.despesa(h, 'Mercado', '90.00', c.fichaDoHumberto.id, [
      c.fichaDoHumberto.id,
      c.ana.ficha.id,
      c.tia.id,
    ]);
    // A Ana fecha a parte dela antes: o fechamento fica OPEN e o upsert não colide mais.
    expect((await c.fechar(c.ana.headers)).statusCode).toBe(201);

    const respostas = await Promise.all([c.fechar(h), c.fechar(h)]);
    expect(respostas.map((resposta) => resposta.statusCode).sort()).toEqual([201, 422]);

    const cotas = await app.prisma.expenseShare.findMany({
      where: { expenseId: criada.json().id },
      select: { id: true },
    });
    const obrigacoes = await app.prisma.obligation.findMany({
      where: { originType: 'GROUP_EXPENSE', originId: { in: cotas.map((cota) => cota.id) } },
      include: { payments: true },
    });
    expect(obrigacoes).toHaveLength(2);
    for (const obrigacao of obrigacoes) {
      expect(obrigacao.payments).toHaveLength(1);
      expect(obrigacao.status).toBe('SETTLED');
    }
  });

  it('estornar o acerto de um período fechado permite fechá-lo de novo (EXP-016)', async () => {
    const c = await grupoDaCasa();
    const h = { cookie: c.humberto.cookie };
    const criada = await c.despesa(h, 'Mercado', '300.00', c.fichaDoHumberto.id, [
      c.fichaDoHumberto.id,
      c.tia.id,
    ]);
    expect((await c.fechar(h)).json()).toMatchObject({ fechado: true });

    const { id } = await obrigacaoDaDespesa(criada.json().id);
    await app.inject({ method: 'DELETE', url: `/lancamentos/${id}/baixa`, headers: h });

    const lista = await app.inject({
      method: 'GET',
      url: `/grupos/${c.grupoId}/fechamentos`,
      headers: h,
    });
    expect(lista.json()[0]).toMatchObject({ periodo, fechado: false, fechadoEm: null });
    expect((await previaDe(c, h)).json()).toMatchObject({ obrigacoesSuas: 1 });

    const deNovo = await c.fechar(h);
    expect(deNovo.statusCode).toBe(201);
    expect(deNovo.json()).toMatchObject({ fechado: true, obrigacoesQuitadas: 1 });
    expect((await c.fechar(h)).json().mensagem).toBe('Este período já foi fechado');
  });

  it('despesa lançada depois do fechamento reabre o período (EXP-016)', async () => {
    const c = await grupoDaCasa();
    const h = { cookie: c.humberto.cookie };
    await c.despesa(h, 'Mercado', '300.00', c.fichaDoHumberto.id, [c.fichaDoHumberto.id, c.tia.id]);
    expect((await c.fechar(h)).json()).toMatchObject({ fechado: true });

    await c.despesa(h, 'Padaria', '20.00', c.fichaDoHumberto.id, [c.fichaDoHumberto.id, c.tia.id]);

    expect((await previaDe(c, h)).json()).toMatchObject({ obrigacoesSuas: 1 });
    const deNovo = await c.fechar(h);
    expect(deNovo.statusCode).toBe(201);
    expect(deNovo.json()).toMatchObject({ fechado: true, obrigacoesQuitadas: 1 });
  });

  it('confirmar o último acerto pendente fecha o período (EXP-016)', async () => {
    const c = await grupoDaCasa();
    const h = { cookie: c.humberto.cookie };
    const criada = await c.despesa(h, 'Mercado', '100.00', c.fichaDoHumberto.id, [
      c.fichaDoHumberto.id,
      c.ana.ficha.id,
    ]);
    expect((await c.fechar(c.ana.headers)).json()).toMatchObject({ fechado: false });

    const obrigacao = await obrigacaoDaDespesa(criada.json().id);
    const confirmar = await app.inject({
      method: 'POST',
      url: `/lancamentos/${obrigacao.id}/pagamentos/${obrigacao.payments[0]!.id}/confirmar`,
      headers: h,
    });
    expect(confirmar.statusCode).toBe(200);

    const lista = await app.inject({
      method: 'GET',
      url: `/grupos/${c.grupoId}/fechamentos`,
      headers: h,
    });
    expect(lista.json()[0]).toMatchObject({ periodo, fechado: true });
  });

  it('autor não exclui despesa com acerto pendente de outro membro (EXP-017)', async () => {
    const c = await grupoDaCasa();
    const h = { cookie: c.humberto.cookie };
    const criada = await c.despesa(h, 'Mercado', '100.00', c.fichaDoHumberto.id, [
      c.fichaDoHumberto.id,
      c.ana.ficha.id,
    ]);
    expect((await c.fechar(c.ana.headers)).statusCode).toBe(201);

    const excluir = await app.inject({
      method: 'DELETE',
      url: `/despesas/${criada.json().id}`,
      headers: h,
    });
    expect(excluir.statusCode).toBe(422);
    expect(excluir.json().mensagem).toContain('Estorne o pagamento antes');
    expect((await obrigacaoDaDespesa(criada.json().id)).payments).toHaveLength(1);
  });

  it('a prévia não oferece fechar a quem já fechou e espera a confirmação (EXP-018)', async () => {
    const c = await grupoDaCasa();
    await c.despesa({ cookie: c.humberto.cookie }, 'Mercado', '100.00', c.fichaDoHumberto.id, [
      c.fichaDoHumberto.id,
      c.ana.ficha.id,
    ]);
    expect((await previaDe(c, c.ana.headers)).json()).toMatchObject({ obrigacoesSuas: 1 });
    expect((await c.fechar(c.ana.headers)).statusCode).toBe(201);

    expect((await previaDe(c, c.ana.headers)).json()).toMatchObject({
      obrigacoesSuas: 0,
      obrigacoesEmAberto: 1,
    });
    // Quem recebe ainda tem o que fazer: confirmar.
    expect((await previaDe(c, { cookie: c.humberto.cookie })).json()).toMatchObject({
      obrigacoesSuas: 1,
    });
  });

  it('membro vê o dono pelo nome, e não como "Eu" (EXP-019 / INI-008)', async () => {
    const c = await grupoDaCasa();
    // A ficha própria nasce "Eu" no cadastro pela tela; o helper de teste a cria com o nome.
    await app.prisma.person.update({ where: { id: c.fichaDoHumberto.id }, data: { name: 'Eu' } });
    await c.despesa({ cookie: c.humberto.cookie }, 'Mercado', '100.00', c.fichaDoHumberto.id, [
      c.fichaDoHumberto.id,
      c.ana.ficha.id,
    ]);

    const nomeNaLista = async (headers: object) =>
      (
        await app.inject({
          method: 'GET',
          url: '/pessoas',
          headers: headers as Record<string, string>,
        })
      )
        .json()
        .find((pessoa: { id: string }) => pessoa.id === c.fichaDoHumberto.id).nome;

    expect(await nomeNaLista(c.ana.headers)).toBe('Humberto');
    expect(await nomeNaLista({ cookie: c.humberto.cookie })).toBe('Eu');

    const aPagar = await app.inject({
      method: 'GET',
      url: `/lancamentos?direcao=PAYABLE&mes=${periodo}`,
      headers: c.ana.headers,
    });
    expect(aPagar.json().map((item: { contraparte: string }) => item.contraparte)).toContain(
      'Humberto',
    );

    const previa = (await previaDe(c, c.ana.headers)).json();
    expect(previa.transferencias).toMatchObject([{ de: 'Ana', para: 'Humberto' }]);
    expect((await previaDe(c, { cookie: c.humberto.cookie })).json().transferencias).toMatchObject([
      { de: 'Ana', para: 'Eu' },
    ]);
  });

  it('nome do rolê e descrição da despesa têm limite e não dão erro interno (INI-003)', async () => {
    const c = await grupoDaCasa();
    const h = { cookie: c.humberto.cookie };
    const role = (nome: string) =>
      app.inject({
        method: 'POST',
        url: `/grupos/${c.grupoId}/roles`,
        headers: h,
        payload: { nome, data: hoje },
      });

    expect((await role('a'.repeat(81))).statusCode).toBe(400);
    expect((await role('\u200B\u200B')).statusCode).toBe(400);
    const comNulo = await role('\u0000ab');
    expect(comNulo.statusCode).toBe(201);
    expect(comNulo.json().nome).toBe('ab');

    const despesa = await c.despesa(h, '\u0000Pão', '10.00', c.fichaDoHumberto.id, [
      c.fichaDoHumberto.id,
      c.tia.id,
    ]);
    expect(despesa.statusCode).toBe(201);
    expect(
      (await c.despesa(h, 'a'.repeat(121), '10.00', c.fichaDoHumberto.id, [])).statusCode,
    ).toBe(400);
  });

  it('mês de referência fora de 1900–2100 é recusado (EXP-021)', async () => {
    const humberto = await dono();
    const h = { cookie: humberto.cookie };

    const lista = await app.inject({
      method: 'GET',
      url: '/lancamentos?direcao=PAYABLE&mes=2101-01',
      headers: h,
    });
    expect(lista.statusCode).toBe(400);
    expect(lista.json().campo).toBe('mes');

    const recorrencia = await app.inject({
      method: 'POST',
      url: '/recorrencias',
      headers: h,
      payload: {
        direcao: 'PAYABLE',
        descricao: 'Internet',
        valor: '125.00',
        diaDoVencimento: 5,
        formaDePagamento: 'CASH',
        inicioEm: '0001-01',
      },
    });
    expect(recorrencia.statusCode).toBe(400);
    expect(recorrencia.json().campo).toBe('inicioEm');
  });

  it('nome só de brancos que o Unicode chama de letra é recusado (INI-003)', async () => {
    const humberto = await dono();

    for (const nome of ['\u3164\u3164', '\u2800\u2800', '\u200e\u200f\u202e', '--']) {
      const resposta = await app.inject({
        method: 'POST',
        url: '/espacos',
        headers: { cookie: humberto.cookie },
        payload: { nome },
      });
      expect(resposta.statusCode).toBe(400);
    }
  });

  it('vencimento fora do formato AAAA-MM-DD é recusado sem erro interno (INI-008)', async () => {
    const humberto = await dono();

    for (const vencimento of ['1', ' 2026-02-31', '+275760-09-13', '-000001-01-01']) {
      const resposta = await app.inject({
        method: 'POST',
        url: '/lancamentos',
        headers: { cookie: humberto.cookie },
        payload: {
          direcao: 'PAYABLE',
          descricao: 'Conta',
          valor: '10.00',
          vencimento,
          formaDePagamento: 'CASH',
          contraparte: 'Mercado',
        },
      });
      expect(resposta.statusCode).toBe(400);
    }
  });

  it('WhatsApp só de pontuação é recusado (INI-009)', async () => {
    const humberto = await dono();

    const resposta = await app.inject({
      method: 'POST',
      url: '/pessoas',
      headers: { cookie: humberto.cookie },
      payload: { nome: 'Tia', telefone: '-()' },
    });

    expect(resposta.statusCode).toBe(400);
  });
});

describe('resumo do cartão para o familiar', () => {
  const mes = new Date().toISOString().slice(0, 7);

  /** Uma compra no cartão do titular com a cota inteira de outra ficha, como o rateio grava. */
  async function compraRepassada(
    titular: Awaited<ReturnType<typeof dono>>,
    devedora: { id: string },
  ) {
    const fichaDoTitular = await app.prisma.person.findFirstOrThrow({
      where: { userId: titular.usuario.id, spaceId: titular.espaco.id },
    });
    const cartao = await app.prisma.creditCard.create({
      data: {
        ownerUserId: titular.usuario.id,
        spaceId: titular.espaco.id,
        name: 'Nubank',
        closingDay: 10,
        dueDay: 20,
        creditLimit: '5000.00',
      },
    });
    const fatura = await app.prisma.invoice.create({
      data: {
        cardId: cartao.id,
        referenceMonth: mes,
        closingDate: new Date(`${mes}-10T00:00:00Z`),
        dueDate: new Date(`${mes}-20T00:00:00Z`),
      },
    });
    const compra = await app.prisma.invoiceEntry.create({
      data: {
        invoiceId: fatura.id,
        date: new Date(`${mes}-02T00:00:00Z`),
        description: 'Farmácia',
        amount: '83.88',
        dedupeHash: 'farmacia',
      },
    });
    const cota = await app.prisma.entryShare.create({
      data: { entryId: compra.id, personId: devedora.id, amount: '83.88' },
    });
    await app.prisma.obligation.create({
      data: {
        description: 'Farmácia',
        amount: '83.88',
        dueDate: fatura.dueDate,
        debtorId: devedora.id,
        creditorId: fichaDoTitular.id,
        originType: 'CARD_ENTRY',
        originId: cota.id,
        paymentMethod: 'CREDIT_CARD',
      },
    });

    return cartao;
  }

  async function aPagar(headers: Record<string, string>) {
    const resposta = await app.inject({
      method: 'GET',
      url: '/lancamentos?direcao=PAYABLE&situacao=TODAS',
      headers,
    });
    expect(resposta.statusCode).toBe(200);

    return resposta.json().find((l: { descricao: string }) => l.descricao === 'Farmácia');
  }

  async function queUso(headers: Record<string, string>) {
    const resposta = await app.inject({ method: 'GET', url: '/cartoes/que-uso', headers });
    expect(resposta.statusCode).toBe(200);

    return resposta.json();
  }

  it('sem liberação, o membro não recebe vencimento nem limite', async () => {
    const humberto = await dono();
    const ana = await membro(humberto.espaco.id, 'Ana', 'ana@exemplo.com', 'EDITOR');
    await compraRepassada(humberto, ana.ficha);

    const compra = await aPagar(ana.headers);
    expect(compra).toMatchObject({ resumoDoCartao: true, vencimentoOculto: true });
    // O dia nem chega ao navegador: só o mês, no dia 1º.
    expect(compra.vencimento).toBe(`${mes}-01T00:00:00.000Z`);

    expect(await queUso(ana.headers)).toEqual([
      expect.objectContaining({
        nome: 'Nubank',
        titular: 'Humberto',
        suaParte: '83.88',
        // A parte de cada fatura, para a lista mostrar a do mês atual.
        porMes: [{ mes, valor: '83.88' }],
        vencimento: null,
        disponivel: null,
      }),
    ]);
  });

  it('a compra parcelada da familiar no cartão do titular aparece nos parcelamentos dela', async () => {
    const humberto = await dono();
    const ana = await membro(humberto.espaco.id, 'Ana', 'ana@exemplo.com', 'EDITOR');
    const bruno = await membro(humberto.espaco.id, 'Bruno', 'bruno@exemplo.com', 'EDITOR');
    const cartao = await compraRepassada(humberto, ana.ficha);

    // Uma compra de 3 × R$ 300 em que a Ana fica com R$ 100 de cada parcela.
    const parcelamento = await app.prisma.installment.create({
      data: {
        cardId: cartao.id,
        description: 'Geladeira',
        descriptionKey: 'geladeira',
        amount: '300.00',
        installments: 3,
        firstMonth: mes,
        firstNumber: 1,
      },
    });
    const fatura = await app.prisma.invoice.findFirstOrThrow({ where: { cardId: cartao.id } });
    const cotas: string[] = [];
    for (const numero of [1, 2]) {
      const parcela = await app.prisma.invoiceEntry.create({
        data: {
          invoiceId: fatura.id,
          date: new Date(`${mes}-03T00:00:00Z`),
          description: 'Geladeira',
          amount: '300.00',
          dedupeHash: `geladeira-${numero}`,
          installmentId: parcelamento.id,
          installmentNumber: numero,
          projected: numero === 2,
        },
      });
      const cota = await app.prisma.entryShare.create({
        data: { entryId: parcela.id, personId: ana.ficha.id, amount: '100.00' },
      });
      cotas.push(cota.id);
    }

    const lista = async (headers: Record<string, string>) => {
      const resposta = await app.inject({ method: 'GET', url: '/parcelamentos', headers });
      expect(resposta.statusCode).toBe(200);
      return resposta.json();
    };

    expect(await lista(ana.headers)).toEqual([
      expect.objectContaining({
        descricao: 'Geladeira',
        cartao: 'Nubank de Humberto',
        // A cota dela, e não a parcela cheia do cartão.
        valorDaParcela: '100.00',
        valorTotal: '300.00',
        // A 1ª já veio no extrato, e é a atual; mas ela ainda não pagou nada.
        parcelaAtual: 1,
        parcelasPagas: 0,
        restante: '300.00',
        somenteLeitura: true,
      }),
    ]);

    // Com a baixa da cota da 1ª parcela na conta dela, a 1ª passa a ser paga.
    const fichaDoTitular = await app.prisma.person.findFirstOrThrow({
      where: { userId: humberto.usuario.id, spaceId: humberto.espaco.id },
    });
    await app.prisma.obligation.create({
      data: {
        description: 'Geladeira',
        amount: '100.00',
        settledAmount: '100.00',
        status: 'SETTLED',
        settledAt: new Date(),
        dueDate: fatura.dueDate,
        debtorId: ana.ficha.id,
        creditorId: fichaDoTitular.id,
        originType: 'CARD_ENTRY',
        originId: cotas[0]!,
        paymentMethod: 'CREDIT_CARD',
      },
    });
    const depois = (await lista(ana.headers))[0];
    expect(depois).toMatchObject({ parcelaAtual: 1, parcelasPagas: 1, restante: '200.00' });
    expect(depois.parcelas.map((p: { paga: boolean }) => p.paga)).toEqual([true, false]);

    // Quem não tem cota não vê, e o titular continua com a parcela cheia e editável.
    expect(await lista(bruno.headers)).toEqual([]);
    expect(await lista({ cookie: humberto.cookie })).toEqual([
      expect.objectContaining({ valorTotal: '900.00', somenteLeitura: false }),
    ]);
  });

  it('com cada liberação, o membro recebe o vencimento e o limite', async () => {
    const humberto = await dono();
    const ana = await membro(humberto.espaco.id, 'Ana', 'ana@exemplo.com', 'EDITOR');
    const cartao = await compraRepassada(humberto, ana.ficha);
    const liberar = (verVencimento: boolean, verLimite: boolean) =>
      app.inject({
        method: 'PUT',
        url: `/cartoes/${cartao.id}/acessos/${ana.usuario.id}`,
        headers: { cookie: humberto.cookie },
        payload: { verVencimento, verLimite },
      });

    expect((await liberar(true, false)).statusCode).toBe(200);
    const compra = await aPagar(ana.headers);
    expect(compra).toMatchObject({ resumoDoCartao: true, vencimentoOculto: false });
    expect(compra.vencimento).toBe(`${mes}-20T00:00:00.000Z`);
    expect((await queUso(ana.headers))[0]).toMatchObject({ disponivel: null });
    expect((await queUso(ana.headers))[0].vencimento).toBe(`${mes}-20T00:00:00.000Z`);

    expect((await liberar(false, true)).statusCode).toBe(200);
    expect((await aPagar(ana.headers)).vencimentoOculto).toBe(true);
    expect((await queUso(ana.headers))[0]).toMatchObject({
      vencimento: null,
      disponivel: '4916.12',
      // O campo da última importação vai junto; aqui as compras não vieram de arquivo.
      ultimaImportacao: null,
    });

    // O titular vê na edição do cartão o que liberou.
    const acessos = await app.inject({
      method: 'GET',
      url: `/cartoes/${cartao.id}/acessos`,
      headers: { cookie: humberto.cookie },
    });
    expect(acessos.json()).toEqual([
      expect.objectContaining({ usuarioId: ana.usuario.id, verVencimento: false, verLimite: true }),
    ]);
  });

  it('quem recebeu a visão total do titular continua vendo a compra como antes', async () => {
    const humberto = await dono();
    const ana = await membro(humberto.espaco.id, 'Ana', 'ana@exemplo.com', 'EDITOR');
    await compraRepassada(humberto, ana.ficha);
    await app.inject({
      method: 'POST',
      url: '/familia/visao',
      headers: { cookie: humberto.cookie },
      payload: { usuarioId: ana.usuario.id },
    });

    expect(await aPagar(ana.headers)).toMatchObject({
      resumoDoCartao: false,
      vencimentoOculto: false,
      vencimento: `${mes}-20T00:00:00.000Z`,
    });
  });

  it('o amigo de fora da casa vê a compra como sempre viu', async () => {
    const humberto = await dono();
    const ana = await membro(humberto.espaco.id, 'Ana', 'ana@exemplo.com', 'EDITOR');
    await compraRepassada(humberto, ana.ficha);
    await app.inject({
      method: 'DELETE',
      url: `/familia/membros/${ana.usuario.id}`,
      headers: { cookie: humberto.cookie },
    });

    // Sem `x-espaco`: a Ana cai na casa padrão dela, onde aparecem as fichas de fora.
    expect(await aPagar({ cookie: ana.cookie })).toMatchObject({
      resumoDoCartao: false,
      vencimentoOculto: false,
      vencimento: `${mes}-20T00:00:00.000Z`,
    });
  });

  it('o familiar abre o cartão e vê só as compras dele, e as classifica', async () => {
    const humberto = await dono();
    const ana = await membro(humberto.espaco.id, 'Ana', 'ana@exemplo.com', 'EDITOR');
    const bia = await membro(humberto.espaco.id, 'Bia', 'bia@exemplo.com', 'EDITOR');
    const cartao = await compraRepassada(humberto, ana.ficha);

    // Uma compra da Bia no mesmo cartão: não pode aparecer para a Ana.
    const fatura = await app.prisma.invoice.findFirstOrThrow({ where: { cardId: cartao.id } });
    const daBia = await app.prisma.invoiceEntry.create({
      data: {
        invoiceId: fatura.id,
        date: new Date(`${mes}-03T00:00:00Z`),
        description: 'Livraria',
        amount: '50.00',
        dedupeHash: 'livraria',
      },
    });
    await app.prisma.entryShare.create({
      data: { entryId: daBia.id, personId: bia.ficha.id, amount: '50.00' },
    });

    const compras = await app.inject({
      method: 'GET',
      url: `/cartoes/que-uso/${cartao.id}/compras`,
      headers: ana.headers,
    });
    expect(compras.statusCode).toBe(200);
    expect(compras.json().map((l: { descricao: string }) => l.descricao)).toEqual(['Farmácia']);
    expect(compras.json()[0]).toMatchObject({ vencimentoOculto: true, somenteLeitura: false });

    const categoria = await app.inject({
      method: 'POST',
      url: '/categorias',
      headers: ana.headers,
      payload: { nome: 'Saúde' },
    });
    const classificar = await app.inject({
      method: 'POST',
      url: '/classificar',
      headers: ana.headers,
      payload: { lancamentosIds: [compras.json()[0].id], categoriaId: categoria.json().id },
    });
    expect(classificar.json()).toEqual({ classificados: 1 });

    // O titular não abre o próprio cartão por aqui: para ele há a fatura inteira.
    const doTitular = await app.inject({
      method: 'GET',
      url: `/cartoes/que-uso/${cartao.id}/compras`,
      headers: { cookie: humberto.cookie },
    });
    expect(doTitular.statusCode).toBe(404);
  });

  it('"não fui eu": o titular aceita e a compra volta para a fatura dele', async () => {
    const humberto = await dono();
    const ana = await membro(humberto.espaco.id, 'Ana', 'ana@exemplo.com', 'EDITOR');
    await compraRepassada(humberto, ana.ficha);
    const compra = await aPagar(ana.headers);
    expect(compra.podeContestar).toBe(true);

    const pedido = await app.inject({
      method: 'POST',
      url: '/solicitacoes/contestar',
      headers: ana.headers,
      payload: { lancamentoId: compra.id },
    });
    expect(pedido.statusCode).toBe(201);
    expect(pedido.json()).toMatchObject({ contestacao: true, mensagem: 'Não fui eu' });

    // Pedido em dobro não passa.
    const outro = await app.inject({
      method: 'POST',
      url: '/solicitacoes/contestar',
      headers: ana.headers,
      payload: { lancamentoId: compra.id },
    });
    expect(outro.statusCode).toBe(409);

    // Quem pediu não decide o próprio pedido.
    const aprovaSozinha = await app.inject({
      method: 'POST',
      url: `/solicitacoes/${pedido.json().id}/aprovar`,
      headers: ana.headers,
      payload: {},
    });
    expect(aprovaSozinha.statusCode).toBe(403);

    const aceitar = await app.inject({
      method: 'POST',
      url: `/solicitacoes/${pedido.json().id}/aprovar`,
      headers: { cookie: humberto.cookie },
      payload: {},
    });
    expect(aceitar.statusCode).toBe(200);
    expect(aceitar.json()).toMatchObject({ situacao: 'APPROVED', contestacao: true });

    // A compra saiu da conta da Ana e a cota sumiu da fatura.
    expect(await aPagar(ana.headers)).toBeUndefined();
    expect(await app.prisma.entryShare.count()).toBe(0);
  });

  it('"não fui eu" recusado deixa a compra com quem usa', async () => {
    const humberto = await dono();
    const ana = await membro(humberto.espaco.id, 'Ana', 'ana@exemplo.com', 'EDITOR');
    await compraRepassada(humberto, ana.ficha);
    const compra = await aPagar(ana.headers);

    const pedido = await app.inject({
      method: 'POST',
      url: '/solicitacoes/contestar',
      headers: ana.headers,
      payload: { lancamentoId: compra.id, mensagem: 'Nunca fui nessa farmácia' },
    });
    const recusar = await app.inject({
      method: 'POST',
      url: `/solicitacoes/${pedido.json().id}/recusar`,
      headers: { cookie: humberto.cookie },
      payload: { observacao: 'Foi no dia do seu aniversário' },
    });

    expect(recusar.json()).toMatchObject({ situacao: 'REJECTED' });
    expect(await aPagar(ana.headers)).toMatchObject({ descricao: 'Farmácia', status: 'OPEN' });
  });

  it('não contesta compra já paga nem a dívida de outra pessoa', async () => {
    const humberto = await dono();
    const ana = await membro(humberto.espaco.id, 'Ana', 'ana@exemplo.com', 'EDITOR');
    const bia = await membro(humberto.espaco.id, 'Bia', 'bia@exemplo.com', 'EDITOR');
    await compraRepassada(humberto, ana.ficha);
    const compra = await aPagar(ana.headers);

    const daBia = await app.inject({
      method: 'POST',
      url: '/solicitacoes/contestar',
      headers: bia.headers,
      payload: { lancamentoId: compra.id },
    });
    expect(daBia.statusCode).toBe(404);

    await app.inject({
      method: 'POST',
      url: `/lancamentos/${compra.id}/baixa`,
      headers: ana.headers,
      payload: { dataDaBaixa: new Date().toISOString().slice(0, 10), valorPago: '10.00' },
    });
    expect((await aPagar(ana.headers)).podeContestar).toBe(false);

    const jaPaga = await app.inject({
      method: 'POST',
      url: '/solicitacoes/contestar',
      headers: ana.headers,
      payload: { lancamentoId: compra.id },
    });
    expect(jaPaga.statusCode).toBe(422);
  });

  it('avisos: compra de cartão vira um aviso por cartão, sem o dia que não foi liberado', async () => {
    const humberto = await dono();
    const ana = await membro(humberto.espaco.id, 'Ana', 'ana@exemplo.com', 'EDITOR');
    await compraRepassada(humberto, ana.ficha);

    const avisos = await app.inject({ method: 'GET', url: '/avisos', headers: ana.headers });
    const doCartao = avisos
      .json()
      .itens.filter((aviso: { id: string }) => aviso.id.startsWith('venc-'));

    expect(doCartao).toHaveLength(1);
    expect(doCartao[0]).toMatchObject({ titulo: 'Sua parte no cartão Nubank', valor: '83.88' });
    // Só o mês: o dia 20 é do titular, e ele não liberou.
    expect(doCartao[0].detalhe).toMatch(/^Vence em \p{L}+ de \d{4} · 1 compra$/u);
  });

  it('avisos: o "não fui eu" chega ao titular e a recusa, com o motivo, volta para quem pediu', async () => {
    const humberto = await dono();
    const ana = await membro(humberto.espaco.id, 'Ana', 'ana@exemplo.com', 'EDITOR');
    await compraRepassada(humberto, ana.ficha);
    const compra = await aPagar(ana.headers);
    const pedido = await app.inject({
      method: 'POST',
      url: '/solicitacoes/contestar',
      headers: ana.headers,
      payload: { lancamentoId: compra.id },
    });
    const avisosDe = async (headers: Record<string, string>) =>
      (await app.inject({ method: 'GET', url: '/avisos', headers }))
        .json()
        .itens.filter((aviso: { tipo: string }) => aviso.tipo === 'SOLICITACAO');

    expect(await avisosDe({ cookie: humberto.cookie })).toEqual([
      expect.objectContaining({
        titulo: 'Farmácia',
        detalhe: 'Ana disse que não fez esta compra',
        link: '/app/solicitacoes',
      }),
    ]);
    expect(await avisosDe(ana.headers)).toEqual([]);

    await app.inject({
      method: 'POST',
      url: `/solicitacoes/${pedido.json().id}/recusar`,
      headers: { cookie: humberto.cookie },
      payload: { observacao: 'Foi no seu aniversário' },
    });

    expect(await avisosDe({ cookie: humberto.cookie })).toEqual([]);
    expect(await avisosDe(ana.headers)).toEqual([
      expect.objectContaining({
        detalhe: 'Humberto recusou o seu "Não fui eu": “Foi no seu aniversário”',
      }),
    ]);
  });

  it('só o titular libera ou consulta o que cada membro vê do cartão', async () => {
    const humberto = await dono();
    const ana = await membro(humberto.espaco.id, 'Ana', 'ana@exemplo.com', 'EDITOR');
    const cartao = await compraRepassada(humberto, ana.ficha);

    const mudar = await app.inject({
      method: 'PUT',
      url: `/cartoes/${cartao.id}/acessos/${ana.usuario.id}`,
      headers: ana.headers,
      payload: { verVencimento: true, verLimite: true },
    });
    const consultar = await app.inject({
      method: 'GET',
      url: `/cartoes/${cartao.id}/acessos`,
      headers: ana.headers,
    });

    expect(mudar.statusCode).toBe(404);
    expect(consultar.statusCode).toBe(404);
    expect(await app.prisma.cardAccess.count()).toBe(0);
  });
});
