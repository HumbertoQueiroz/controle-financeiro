import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { limparBanco } from './db.js';
import { criarApp, criarUsuario, logar, type App } from './helpers.js';

let app: App;

beforeEach(async () => {
  await limparBanco();
  app = await criarApp();
});

afterEach(() => app.close());

async function criarPessoa(app: App, cookie: string, payload: Record<string, unknown>) {
  return app.inject({ method: 'POST', url: '/pessoas', headers: { cookie }, payload });
}

describe('cadastro de pessoas', () => {
  it('cadastra terceiro sem exigir que ele tenha conta', async () => {
    await criarUsuario(app, { email: 'ana@exemplo.com' });
    const cookie = await logar(app, 'ana@exemplo.com');

    const resposta = await criarPessoa(app, cookie, {
      nome: 'Bruno do rolê',
      telefone: '(11) 98888-7777',
    });

    expect(resposta.statusCode).toBe(201);
    // O ponto de Person existir separada de User: a despesa do amigo é registrada sem
    // obrigá-lo a criar conta antes.
    expect(resposta.json()).toMatchObject({ nome: 'Bruno do rolê', usuarioId: null });
    expect(resposta.json().telefone).toBe('11988887777');
  });

  it('lista a própria ficha como não editável', async () => {
    await criarUsuario(app, { email: 'ana@exemplo.com', nome: 'Ana' });
    const cookie = await logar(app, 'ana@exemplo.com');

    const lista = await app.inject({ method: 'GET', url: '/pessoas', headers: { cookie } });
    const propria = lista.json().find((p: { nome: string }) => p.nome === 'Ana');

    // A Person espelho é a identidade do usuário nas obrigações. Apagá-la deixaria ele
    // sem contraparte e quebraria os saldos onde ele aparece.
    expect(propria.editavel).toBe(false);
  });

  it('recusa duas pessoas com o mesmo e-mail na mesma agenda', async () => {
    await criarUsuario(app, { email: 'ana@exemplo.com' });
    const cookie = await logar(app, 'ana@exemplo.com');

    await criarPessoa(app, cookie, { nome: 'Bruno', email: 'bruno@exemplo.com' });
    const repetida = await criarPessoa(app, cookie, {
      nome: 'Bruno de novo',
      email: 'Bruno@Exemplo.com',
    });

    // Ambiguidade aqui tornaria indefinido a quem uma dívida pertence, e o convite não
    // saberia qual das duas vincular.
    expect(repetida.statusCode).toBe(409);
  });

  it('não enxerga nem altera pessoa de outro dono', async () => {
    await criarUsuario(app, { email: 'ana@exemplo.com' });
    await criarUsuario(app, { email: 'bruno@exemplo.com' });

    const ana = await logar(app, 'ana@exemplo.com');
    const bruno = await logar(app, 'bruno@exemplo.com');

    const pessoa = await criarPessoa(app, ana, { nome: 'Carla' });

    const listaDoBruno = await app.inject({
      method: 'GET',
      url: '/pessoas',
      headers: { cookie: bruno },
    });
    expect(listaDoBruno.json().some((p: { nome: string }) => p.nome === 'Carla')).toBe(false);

    // 404 e não 403: responder "existe, mas não é sua" permitiria varrer ids para
    // descobrir quem está cadastrado no sistema.
    const tentativa = await app.inject({
      method: 'PATCH',
      url: `/pessoas/${pessoa.json().id}`,
      headers: { cookie: bruno },
      payload: { nome: 'Sequestrada' },
    });
    expect(tentativa.statusCode).toBe(404);
  });
});

describe('exclusão de pessoa', () => {
  it('apaga de verdade quem não tem obrigação nenhuma', async () => {
    await criarUsuario(app, { email: 'ana@exemplo.com' });
    const cookie = await logar(app, 'ana@exemplo.com');
    const pessoa = await criarPessoa(app, cookie, { nome: 'Carla' });

    const resposta = await app.inject({
      method: 'DELETE',
      url: `/pessoas/${pessoa.json().id}`,
      headers: { cookie },
    });

    expect(resposta.json().anonimizada).toBe(false);
    expect(await app.prisma.person.findUnique({ where: { id: pessoa.json().id } })).toBeNull();
  });

  it('anonimiza quem já aparece num saldo, preservando o valor', async () => {
    const { pessoa: anaPessoa } = await criarUsuario(app, { email: 'ana@exemplo.com' });
    const cookie = await logar(app, 'ana@exemplo.com');
    const carla = await criarPessoa(app, cookie, { nome: 'Carla', email: 'carla@exemplo.com' });

    await app.prisma.obligation.create({
      data: {
        debtorId: carla.json().id,
        creditorId: anaPessoa.id,
        description: 'rateio',
        amount: 80,
        dueDate: new Date(),
        paymentMethod: 'CASH',
        originType: 'GROUP_EXPENSE',
      },
    });

    const resposta = await app.inject({
      method: 'DELETE',
      url: `/pessoas/${carla.json().id}`,
      headers: { cookie },
    });

    // Apagar quem já aparece num saldo faria Ana deixar de ter R$ 80 a receber sem
    // ninguém ter pago — o mesmo motivo pelo qual a exclusão de conta anonimiza.
    expect(resposta.json().anonimizada).toBe(true);

    const restante = await app.prisma.person.findUniqueOrThrow({ where: { id: carla.json().id } });
    expect(restante.name).toBe('Pessoa excluída');
    expect(restante.email).toBeNull();
    expect(await app.prisma.obligation.count()).toBe(1);
  });

  it('impede excluir a própria ficha', async () => {
    await criarUsuario(app, { email: 'ana@exemplo.com', nome: 'Ana' });
    const cookie = await logar(app, 'ana@exemplo.com');

    const lista = await app.inject({ method: 'GET', url: '/pessoas', headers: { cookie } });
    const propria = lista.json().find((p: { editavel: boolean }) => !p.editavel);

    const resposta = await app.inject({
      method: 'DELETE',
      url: `/pessoas/${propria.id}`,
      headers: { cookie },
    });

    expect(resposta.statusCode).toBe(422);
  });
});

describe('vínculo entre pessoa e conta', () => {
  it('vincula por iniciativa do dono, nunca por coincidência de e-mail', async () => {
    await criarUsuario(app, { email: 'ana@exemplo.com' });
    const { usuario: bruno } = await criarUsuario(app, { email: 'bruno@exemplo.com' });
    const cookie = await logar(app, 'ana@exemplo.com');

    const pessoa = await criarPessoa(app, cookie, { nome: 'Bruno', email: 'bruno@exemplo.com' });

    // Só cadastrar com o mesmo e-mail não vincula: não há verificação de e-mail, e o
    // vínculo automático deixaria alguém herdar as dívidas de outra pessoa só por
    // adivinhar o endereço dela.
    expect(pessoa.json().usuarioId).toBeNull();

    const vinculada = await app.inject({
      method: 'POST',
      url: `/pessoas/${pessoa.json().id}/vinculo`,
      headers: { cookie },
      payload: { email: 'bruno@exemplo.com' },
    });

    expect(vinculada.json().usuarioId).toBe(bruno.id);
  });

  it('recusa vincular duas pessoas da mesma agenda à mesma conta', async () => {
    await criarUsuario(app, { email: 'ana@exemplo.com' });
    await criarUsuario(app, { email: 'bruno@exemplo.com' });
    const cookie = await logar(app, 'ana@exemplo.com');

    const primeira = await criarPessoa(app, cookie, { nome: 'Bruno' });
    const segunda = await criarPessoa(app, cookie, { nome: 'Bruninho' });

    await app.inject({
      method: 'POST',
      url: `/pessoas/${primeira.json().id}/vinculo`,
      headers: { cookie },
      payload: { email: 'bruno@exemplo.com' },
    });

    // Duas fichas apontando para a mesma conta duplicariam o que ela deve, e o saldo
    // apareceria dobrado.
    const repetida = await app.inject({
      method: 'POST',
      url: `/pessoas/${segunda.json().id}/vinculo`,
      headers: { cookie },
      payload: { email: 'bruno@exemplo.com' },
    });

    expect(repetida.statusCode).toBe(409);
  });

  it('recusa vincular a conta inexistente', async () => {
    await criarUsuario(app, { email: 'ana@exemplo.com' });
    const cookie = await logar(app, 'ana@exemplo.com');
    const pessoa = await criarPessoa(app, cookie, { nome: 'Carla' });

    const resposta = await app.inject({
      method: 'POST',
      url: `/pessoas/${pessoa.json().id}/vinculo`,
      headers: { cookie },
      payload: { email: 'ninguem@exemplo.com' },
    });

    expect(resposta.statusCode).toBe(404);
  });
});

describe('cor da pessoa', () => {
  let cookie: string;

  beforeEach(async () => {
    await criarUsuario(app, { email: 'ana@exemplo.com' });
    cookie = await logar(app, 'ana@exemplo.com');
  });

  it('atribui cores diferentes a quem entra em seguida', async () => {
    const cores: string[] = [];

    for (const nome of ['Bruno', 'Carla', 'Diego']) {
      const criada = await criarPessoa(app, cookie, { nome });

      cores.push(criada.json().cor);
    }

    // A cor gira pela ordem de cadastro. Sorteando, duas pessoas cadastradas em seguida
    // poderiam sair com a mesma cor — e a cor existe justamente para distingui-las.
    expect(new Set(cores).size).toBe(3);
    expect(cores.every((cor) => /^#[0-9a-f]{6}$/i.test(cor))).toBe(true);
  });

  it('aceita a cor escolhida e permite trocar depois', async () => {
    const criada = await criarPessoa(app, cookie, { nome: 'Bruno', cor: '#3b82f6' });

    expect(criada.json().cor).toBe('#3b82f6');

    const trocada = await app.inject({
      method: 'PATCH',
      url: `/pessoas/${criada.json().id}`,
      headers: { cookie },
      payload: { cor: '#ec4899' },
    });

    expect(trocada.json().cor).toBe('#ec4899');
  });

  it('recusa cor que não é hexadecimal', async () => {
    const resposta = await criarPessoa(app, cookie, { nome: 'Bruno', cor: 'azul' });

    expect(resposta.statusCode).toBe(400);
  });
});

/**
 * Põe um usuário dentro do espaço de outro, com papel e ficha própria naquele espaço.
 * É o que o aceite do convite da família fará; aqui vai direto ao banco para o teste
 * verificar o escopo, e não o convite.
 */
async function entrarNoEspaco(
  app: App,
  espacoId: string,
  usuario: { id: string; name: string },
  papel: 'EDITOR' | 'COLLABORATOR' | 'VIEWER',
) {
  await app.prisma.member.create({ data: { spaceId: espacoId, userId: usuario.id, role: papel } });
  await app.prisma.person.create({
    data: { name: usuario.name, spaceId: espacoId, ownerId: usuario.id, userId: usuario.id },
  });
}

describe('pessoas no espaço da família', () => {
  it('são da casa: um editor vê e cadastra no mesmo espaço do dono', async () => {
    const { espaco } = await criarUsuario(app, { email: 'ana@exemplo.com', nome: 'Ana' });
    const { usuario: bruno } = await criarUsuario(app, {
      email: 'bruno@exemplo.com',
      nome: 'Bruno',
    });
    await entrarNoEspaco(app, espaco.id, bruno, 'EDITOR');

    const ana = await logar(app, 'ana@exemplo.com');
    const doBruno = { cookie: await logar(app, 'bruno@exemplo.com'), 'x-espaco': espaco.id };

    await criarPessoa(app, ana, { nome: 'Carla' });
    const criada = await app.inject({
      method: 'POST',
      url: '/pessoas',
      headers: doBruno,
      payload: { nome: 'Davi' },
    });
    expect(criada.statusCode).toBe(201);

    const listaDoBruno = (
      await app.inject({ method: 'GET', url: '/pessoas', headers: doBruno })
    ).json() as { nome: string; editavel: boolean }[];
    const nomes = listaDoBruno.map((pessoa) => pessoa.nome);

    expect(nomes).toEqual(expect.arrayContaining(['Ana', 'Bruno', 'Carla', 'Davi']));
    // A ficha de cada membro é a identidade dele nas obrigações da casa: ninguém a apaga
    // pela lista de pessoas, nem a do outro membro.
    expect(listaDoBruno.find((pessoa) => pessoa.nome === 'Ana')!.editavel).toBe(false);
    expect(listaDoBruno.find((pessoa) => pessoa.nome === 'Carla')!.editavel).toBe(true);

    const listaDaAna = (
      await app.inject({ method: 'GET', url: '/pessoas', headers: { cookie: ana } })
    ).json() as { nome: string }[];
    expect(listaDaAna.map((pessoa) => pessoa.nome)).toContain('Davi');
  });

  it('impede excluir a ficha de outro membro do espaço', async () => {
    const { espaco } = await criarUsuario(app, { email: 'ana@exemplo.com', nome: 'Ana' });
    const { usuario: bruno } = await criarUsuario(app, {
      email: 'bruno@exemplo.com',
      nome: 'Bruno',
    });
    await entrarNoEspaco(app, espaco.id, bruno, 'EDITOR');
    const ana = await logar(app, 'ana@exemplo.com');

    const fichaDoBruno = await app.prisma.person.findFirstOrThrow({
      where: { spaceId: espaco.id, userId: bruno.id },
    });

    const resposta = await app.inject({
      method: 'DELETE',
      url: `/pessoas/${fichaDoBruno.id}`,
      headers: { cookie: ana },
    });

    expect(resposta.statusCode).toBe(422);
  });

  it('o leitor vê as pessoas, mas não cadastra', async () => {
    const { espaco } = await criarUsuario(app, { email: 'ana@exemplo.com', nome: 'Ana' });
    const { usuario: vovo } = await criarUsuario(app, { email: 'vovo@exemplo.com', nome: 'Vovó' });
    await entrarNoEspaco(app, espaco.id, vovo, 'VIEWER');

    const daVovo = { cookie: await logar(app, 'vovo@exemplo.com'), 'x-espaco': espaco.id };

    const lista = await app.inject({ method: 'GET', url: '/pessoas', headers: daVovo });
    expect(lista.statusCode).toBe(200);
    expect(lista.json().map((pessoa: { nome: string }) => pessoa.nome)).toContain('Ana');

    const criada = await app.inject({
      method: 'POST',
      url: '/pessoas',
      headers: daVovo,
      payload: { nome: 'Intrusa' },
    });
    expect(criada.statusCode).toBe(403);
  });

  it('a cor gira pela contagem do espaço, e não de quem cadastra', async () => {
    const { espaco } = await criarUsuario(app, { email: 'ana@exemplo.com', nome: 'Ana' });
    const { usuario: bruno } = await criarUsuario(app, {
      email: 'bruno@exemplo.com',
      nome: 'Bruno',
    });
    await entrarNoEspaco(app, espaco.id, bruno, 'EDITOR');

    const ana = await logar(app, 'ana@exemplo.com');
    const doBruno = { cookie: await logar(app, 'bruno@exemplo.com'), 'x-espaco': espaco.id };

    const daAna = await criarPessoa(app, ana, { nome: 'Carla' });
    const doOutro = await app.inject({
      method: 'POST',
      url: '/pessoas',
      headers: doBruno,
      payload: { nome: 'Davi' },
    });

    // Contando por autor, as duas seriam a "segunda pessoa" de cada um e sairiam da mesma
    // cor — justamente na mesma lista, onde a cor existe para distingui-las.
    expect(daAna.json().cor).not.toBe(doOutro.json().cor);
  });
});
