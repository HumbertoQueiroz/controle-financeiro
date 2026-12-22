import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { limparBanco } from './db.js';
import { criarApp, criarUsuario, logar, type App } from './helpers.js';

let app: App;
let cookie: string;

beforeEach(async () => {
  await limparBanco();
  app = await criarApp();
  await criarUsuario(app, { email: 'ana@exemplo.com', nome: 'Ana' });
  cookie = await logar(app, 'ana@exemplo.com');
});

afterEach(() => app.close());

function lancar(payload: Record<string, unknown>) {
  return app.inject({ method: 'POST', url: '/lancamentos', headers: { cookie }, payload });
}

function listar(direcao: string, extra = '') {
  return app.inject({
    method: 'GET',
    url: `/lancamentos?direcao=${direcao}${extra}`,
    headers: { cookie },
  });
}

const SALARIO = {
  direcao: 'RECEIVABLE',
  descricao: 'Salário',
  valor: '5000.00',
  vencimento: '2026-08-05',
  formaDePagamento: 'CASH',
  contraparte: 'Empresa X',
};

const ALUGUEL = {
  direcao: 'PAYABLE',
  descricao: 'Aluguel',
  valor: '1800.00',
  vencimento: '2026-08-10',
  formaDePagamento: 'CASH',
  contraparte: 'Imobiliária',
};

describe('lançamento avulso', () => {
  it('registra entrada sem exigir devedor cadastrado', async () => {
    const resposta = await lancar(SALARIO);

    expect(resposta.statusCode).toBe(201);
    // Quem paga o salário é o empregador. Obrigar a cadastrá-lo como pessoa só para
    // lançar a receita seria atrito sem ganho.
    expect(resposta.json()).toMatchObject({
      direcao: 'RECEIVABLE',
      contraparte: 'Empresa X',
      dataDaBaixa: null,
      restante: '5000.00',
    });
  });

  it('registra saída', async () => {
    const resposta = await lancar(ALUGUEL);

    expect(resposta.json().direcao).toBe('PAYABLE');
  });

  it('separa as duas listas pelo lado do lançamento', async () => {
    await lancar(SALARIO);
    await lancar(ALUGUEL);

    const receber = await app.inject({
      method: 'GET',
      url: '/lancamentos?direcao=RECEIVABLE',
      headers: { cookie },
    });
    const pagar = await app.inject({
      method: 'GET',
      url: '/lancamentos?direcao=PAYABLE',
      headers: { cookie },
    });

    expect(receber.json().map((i: { descricao: string }) => i.descricao)).toEqual(['Salário']);
    expect(pagar.json().map((i: { descricao: string }) => i.descricao)).toEqual(['Aluguel']);
  });

  it('não enxerga lançamento de outra pessoa', async () => {
    const criado = await lancar(SALARIO);

    await criarUsuario(app, { email: 'bruno@exemplo.com' });
    const bruno = await logar(app, 'bruno@exemplo.com');

    const lista = await app.inject({
      method: 'GET',
      url: '/lancamentos?direcao=RECEIVABLE',
      headers: { cookie: bruno },
    });
    expect(lista.json()).toHaveLength(0);

    const tentativa = await app.inject({
      method: 'PATCH',
      url: `/lancamentos/${criado.json().id}`,
      headers: { cookie: bruno },
      payload: { valor: '1.00' },
    });
    expect(tentativa.statusCode).toBe(404);
  });
});

/**
 * Dois membros na mesma casa: o lançamento é privado de quem lançou.
 *
 * O dono do espaço não é exceção — papel decide o que se pode fazer, e a privacidade decide
 * o que se vê. Só a liberação de visão (`ViewGrant`) abre os lançamentos de um para o outro.
 */
describe('privacidade entre membros do mesmo espaço', () => {
  let espacoDaAna: string;
  let carlaId: string;
  let anaId: string;
  let cookieDaCarla: string;

  /** Põe a conta no espaço da Ana com um papel, junto da ficha dela naquela casa. */
  async function entrarNaCasaDaAna(email: string, nome: string, papel: 'EDITOR' | 'VIEWER') {
    const { usuario } = await criarUsuario(app, { email, nome });

    await app.prisma.member.create({
      data: { spaceId: espacoDaAna, userId: usuario.id, role: papel },
    });
    await app.prisma.person.create({
      data: { name: nome, ownerId: anaId, spaceId: espacoDaAna, userId: usuario.id },
    });

    return { id: usuario.id, cookie: await logar(app, email) };
  }

  const naCasa = (cookieDeQuem: string) => ({ cookie: cookieDeQuem, 'x-espaco': espacoDaAna });

  beforeEach(async () => {
    const ana = await app.prisma.user.findFirstOrThrow({ where: { email: 'ana@exemplo.com' } });
    anaId = ana.id;
    espacoDaAna = ana.defaultSpaceId!;

    const carla = await entrarNaCasaDaAna('carla@exemplo.com', 'Carla', 'EDITOR');
    carlaId = carla.id;
    cookieDaCarla = carla.cookie;
  });

  async function lancarComoCarla() {
    const resposta = await app.inject({
      method: 'POST',
      url: '/lancamentos',
      headers: naCasa(cookieDaCarla),
      payload: { ...ALUGUEL, descricao: 'Presente surpresa' },
    });
    expect(resposta.statusCode).toBe(201);

    return resposta.json().id as string;
  }

  it('o lançamento de um membro não aparece para o outro, nem para o dono do espaço', async () => {
    const daCarla = await lancarComoCarla();
    await lancar(SALARIO);

    // A Ana é dona do espaço e não vê o que a Carla lançou.
    const daAna = await app.inject({
      method: 'GET',
      url: '/lancamentos?direcao=PAYABLE&situacao=TODAS',
      headers: { cookie },
    });
    expect(daAna.json()).toHaveLength(0);

    // E também não altera: ninguém edita o que não vê.
    const tentativa = await app.inject({
      method: 'PATCH',
      url: `/lancamentos/${daCarla}`,
      headers: { cookie },
      payload: { valor: '1.00' },
    });
    expect(tentativa.statusCode).toBe(404);

    // O contrário vale igual: a Carla não vê o salário da Ana.
    const vistoPelaCarla = await app.inject({
      method: 'GET',
      url: '/lancamentos?direcao=RECEIVABLE&situacao=TODAS',
      headers: naCasa(cookieDaCarla),
    });
    expect(vistoPelaCarla.json()).toHaveLength(0);
  });

  it('a liberação de visão abre os lançamentos de quem liberou', async () => {
    const daCarla = await lancarComoCarla();

    await app.prisma.viewGrant.create({
      data: { spaceId: espacoDaAna, fromUserId: carlaId, toUserId: anaId },
    });

    const daAna = await app.inject({
      method: 'GET',
      url: '/lancamentos?direcao=PAYABLE&situacao=TODAS',
      headers: { cookie },
    });
    expect(daAna.json().map((item: { id: string }) => item.id)).toEqual([daCarla]);

    // A liberação é de mão única: a Carla continua sem ver o que é da Ana.
    await lancar(SALARIO);
    const vistoPelaCarla = await app.inject({
      method: 'GET',
      url: '/lancamentos?direcao=RECEIVABLE&situacao=TODAS',
      headers: naCasa(cookieDaCarla),
    });
    expect(vistoPelaCarla.json()).toHaveLength(0);
  });

  it('o que se lança na casa da família não aparece no espaço pessoal', async () => {
    await lancarComoCarla();

    const noPessoal = await app.inject({
      method: 'GET',
      url: '/lancamentos?direcao=PAYABLE&situacao=TODAS',
      headers: { cookie: cookieDaCarla },
    });
    expect(noPessoal.json()).toHaveLength(0);
  });

  it('o leitor vê a casa, mas recebe 403 ao tentar lançar', async () => {
    const leitor = await entrarNaCasaDaAna('duda@exemplo.com', 'Duda', 'VIEWER');

    const leitura = await app.inject({
      method: 'GET',
      url: '/lancamentos?direcao=PAYABLE',
      headers: naCasa(leitor.cookie),
    });
    expect(leitura.statusCode).toBe(200);

    const tentativa = await app.inject({
      method: 'POST',
      url: '/lancamentos',
      headers: naCasa(leitor.cookie),
      payload: ALUGUEL,
    });
    expect(tentativa.statusCode).toBe(403);
  });

  it('recusa espaço do qual a pessoa não é membro', async () => {
    await criarUsuario(app, { email: 'estranho@exemplo.com' });
    const estranho = await logar(app, 'estranho@exemplo.com');

    const resposta = await app.inject({
      method: 'GET',
      url: '/lancamentos?direcao=PAYABLE',
      headers: naCasa(estranho),
    });
    expect(resposta.statusCode).toBe(403);
  });
});

describe('baixa', () => {
  it('registra a data informada, e não a de hoje', async () => {
    const criado = await lancar(ALUGUEL);

    const resposta = await app.inject({
      method: 'POST',
      url: `/lancamentos/${criado.json().id}/baixa`,
      headers: { cookie },
      payload: { dataDaBaixa: '2026-08-08' },
    });

    // Quem registra no domingo o que pagou na sexta precisa que o caixa mostre sexta,
    // senão o fechamento do mês erra na virada.
    expect(resposta.json().dataDaBaixa).toContain('2026-08-08');
    expect(resposta.json().status).toBe('SETTLED');
    expect(resposta.json().restante).toBe('0.00');
  });

  it('mantém as duas datas separadas', async () => {
    const criado = await lancar(ALUGUEL);

    const resposta = await app.inject({
      method: 'POST',
      url: `/lancamentos/${criado.json().id}/baixa`,
      headers: { cookie },
      payload: { dataDaBaixa: '2026-09-03' },
    });

    // Vencimento em agosto, baixa em setembro: a conta pertence ao orçamento de agosto e
    // ao caixa de setembro, e as duas leituras são verdadeiras.
    expect(resposta.json().vencimento).toContain('2026-08-10');
    expect(resposta.json().dataDaBaixa).toContain('2026-09-03');
  });

  it('aceita baixa parcial sem marcar como quitado', async () => {
    const criado = await lancar(ALUGUEL);

    const resposta = await app.inject({
      method: 'POST',
      url: `/lancamentos/${criado.json().id}/baixa`,
      headers: { cookie },
      payload: { dataDaBaixa: '2026-08-08', valorPago: '800.00' },
    });

    expect(resposta.json().status).toBe('PARTIAL');
    expect(resposta.json().restante).toBe('1000.00');
    // Baixa parcial não é o momento em que o lançamento saiu do previsto.
    expect(resposta.json().dataDaBaixa).toBeNull();
  });

  it('aceita pagar mais que o título: são juros ou multa', async () => {
    const criado = await lancar(ALUGUEL);

    const resposta = await app.inject({
      method: 'POST',
      url: `/lancamentos/${criado.json().id}/baixa`,
      headers: { cookie },
      payload: { dataDaBaixa: '2026-08-08', valorPago: '1900.00' },
    });

    // Quem paga atrasado paga mais, e recusar obrigava a mentir o valor para dar a baixa.
    expect(resposta.json().status).toBe('SETTLED');
    expect(resposta.json().restante).toBe('0.00');

    // O valor que saiu do banco é o cheio; só o liquidado fica preso ao devido, que é o
    // que o CHECK do banco exige.
    const pagamento = await app.prisma.payment.findFirstOrThrow();
    expect(pagamento.amount.toString()).toBe('1900');
    expect(pagamento.adjustment).toBe(false);
  });

  it('quita com desconto quando a pessoa diz que foi desconto', async () => {
    const criado = await lancar(ALUGUEL);

    const resposta = await app.inject({
      method: 'POST',
      url: `/lancamentos/${criado.json().id}/baixa`,
      headers: { cookie },
      payload: { dataDaBaixa: '2026-08-08', valorPago: '1700.00', quitar: true },
    });

    expect(resposta.json().status).toBe('SETTLED');

    // Duas linhas, e não um título de valor menor: mexer no valor apagaria quanto a dívida
    // era de verdade, e o histórico deixaria de explicar a diferença.
    const pagamentos = await app.prisma.payment.findMany({ orderBy: { adjustment: 'asc' } });
    expect(pagamentos).toHaveLength(2);
    expect(pagamentos[0]!.amount.toString()).toBe('1700');
    expect(pagamentos[1]!.amount.toString()).toBe('100');
    expect(pagamentos[1]!.adjustment).toBe(true);
  });

  it('sem dizer que é desconto, pagar a menor continua sendo parcial', async () => {
    const criado = await lancar(ALUGUEL);

    const resposta = await app.inject({
      method: 'POST',
      url: `/lancamentos/${criado.json().id}/baixa`,
      headers: { cookie },
      payload: { dataDaBaixa: '2026-08-08', valorPago: '1700.00' },
    });

    // As duas coisas são diferentes, e só quem deu a baixa sabe qual foi.
    expect(resposta.json().status).toBe('PARTIAL');
    expect(await app.prisma.payment.count()).toBe(1);
  });

  it('estorna a baixa e devolve o lançamento ao previsto', async () => {
    const criado = await lancar(ALUGUEL);
    const id = criado.json().id;

    await app.inject({
      method: 'POST',
      url: `/lancamentos/${id}/baixa`,
      headers: { cookie },
      payload: { dataDaBaixa: '2026-08-08' },
    });

    const estorno = await app.inject({
      method: 'DELETE',
      url: `/lancamentos/${id}/baixa`,
      headers: { cookie },
    });

    expect(estorno.json()).toMatchObject({
      status: 'OPEN',
      dataDaBaixa: null,
      valorLiquidado: '0',
    });
  });

  it('impede alterar valor ou excluir enquanto houver baixa', async () => {
    const criado = await lancar(ALUGUEL);
    const id = criado.json().id;

    await app.inject({
      method: 'POST',
      url: `/lancamentos/${id}/baixa`,
      headers: { cookie },
      payload: { dataDaBaixa: '2026-08-08' },
    });

    // Apagar depois da baixa sumiria com o registro de um dinheiro que trocou de mãos.
    expect(
      (
        await app.inject({
          method: 'PATCH',
          url: `/lancamentos/${id}`,
          headers: { cookie },
          payload: { valor: '10.00' },
        })
      ).statusCode,
    ).toBe(422);

    expect(
      (await app.inject({ method: 'DELETE', url: `/lancamentos/${id}`, headers: { cookie } }))
        .statusCode,
    ).toBe(422);
  });

  it('marca como atrasado o que venceu sem baixa', async () => {
    await lancar({ ...ALUGUEL, vencimento: '2020-01-10' });

    const lista = await app.inject({
      method: 'GET',
      url: '/lancamentos?direcao=PAYABLE',
      headers: { cookie },
    });

    expect(lista.json()[0].atrasado).toBe(true);
  });
});

describe('recorrência', () => {
  const SALARIO_MENSAL = {
    direcao: 'RECEIVABLE',
    descricao: 'Salário',
    valor: '5000.00',
    diaDoVencimento: 5,
    formaDePagamento: 'CASH',
    contraparte: 'Empresa X',
    inicioEm: '2026-08',
  };

  function criarRecorrencia(payload: Record<string, unknown>) {
    return app.inject({ method: 'POST', url: '/recorrencias', headers: { cookie }, payload });
  }

  it('gera a parcela do mês ao abrir o orçamento', async () => {
    await criarRecorrencia(SALARIO_MENSAL);

    const orcamento = await app.inject({
      method: 'GET',
      url: '/orcamento?mes=2026-08',
      headers: { cookie },
    });

    expect(orcamento.json().entradas.previsto).toBe('5000.00');
    expect(orcamento.json().entradas.itens[0]).toMatchObject({
      descricao: 'Salário',
      origem: 'RECURRENCE',
    });
  });

  it('não duplica ao abrir o mesmo mês de novo', async () => {
    await criarRecorrencia(SALARIO_MENSAL);

    await app.inject({ method: 'GET', url: '/orcamento?mes=2026-08', headers: { cookie } });
    await app.inject({ method: 'GET', url: '/orcamento?mes=2026-08', headers: { cookie } });

    // O único (recorrência, mês) no banco é o que garante isso mesmo com duas abas abertas.
    expect(await app.prisma.obligation.count()).toBe(1);
  });

  it('gera parcela distinta em cada mês', async () => {
    await criarRecorrencia(SALARIO_MENSAL);

    await app.inject({ method: 'GET', url: '/orcamento?mes=2026-08', headers: { cookie } });
    await app.inject({ method: 'GET', url: '/orcamento?mes=2026-09', headers: { cookie } });

    const parcelas = await app.prisma.obligation.findMany({ orderBy: { dueDate: 'asc' } });
    expect(parcelas).toHaveLength(2);
    expect(parcelas.map((p) => p.referenceMonth?.trim())).toEqual(['2026-08', '2026-09']);
  });

  it('respeita a vigência', async () => {
    await criarRecorrencia({ ...SALARIO_MENSAL, inicioEm: '2026-08', fimEm: '2026-08' });

    await app.inject({ method: 'GET', url: '/orcamento?mes=2026-07', headers: { cookie } });
    await app.inject({ method: 'GET', url: '/orcamento?mes=2026-09', headers: { cookie } });

    expect(await app.prisma.obligation.count()).toBe(0);
  });

  it('usa o último dia em mês que não tem o dia escolhido', async () => {
    await criarRecorrencia({ ...SALARIO_MENSAL, diaDoVencimento: 31, inicioEm: '2026-02' });

    await app.inject({ method: 'GET', url: '/orcamento?mes=2026-02', headers: { cookie } });

    const parcela = await app.prisma.obligation.findFirstOrThrow();
    // Sem o ajuste, 31 de fevereiro viraria 3 de março e a parcela mudaria de mês.
    expect(parcela.dueDate.toISOString().slice(0, 10)).toBe('2026-02-28');
  });

  it('encerrar mantém o histórico e remove só as parcelas futuras sem baixa', async () => {
    const criada = await criarRecorrencia({ ...SALARIO_MENSAL, inicioEm: '2020-01' });

    await app.inject({ method: 'GET', url: '/orcamento?mes=2020-01', headers: { cookie } });
    await app.inject({ method: 'GET', url: '/orcamento?mes=2099-01', headers: { cookie } });

    await app.inject({
      method: 'DELETE',
      url: `/recorrencias/${criada.json().id}`,
      headers: { cookie },
    });

    const restantes = await app.prisma.obligation.findMany();
    // A parcela de 2020 é um lançamento de verdade; apagá-la mudaria o caixa daquele mês
    // retroativamente. A de 2099 era só previsão.
    expect(restantes).toHaveLength(1);
    expect(restantes[0]!.referenceMonth?.trim()).toBe('2020-01');
  });
});

describe('orçamento do mês', () => {
  it('separa previsto, realizado e em aberto', async () => {
    await lancar(SALARIO);
    const aluguel = await lancar(ALUGUEL);

    await app.inject({
      method: 'POST',
      url: `/lancamentos/${aluguel.json().id}/baixa`,
      headers: { cookie },
      payload: { dataDaBaixa: '2026-08-09' },
    });

    const orcamento = (
      await app.inject({ method: 'GET', url: '/orcamento?mes=2026-08', headers: { cookie } })
    ).json();

    expect(orcamento.entradas).toMatchObject({
      previsto: '5000.00',
      realizado: '0.00',
      emAberto: '5000.00',
    });
    expect(orcamento.saidas).toMatchObject({
      previsto: '1800.00',
      realizado: '1800.00',
      emAberto: '0.00',
    });

    expect(orcamento.saldoPrevisto).toBe('3200.00');
    // O caixa do mês: só o que se moveu. O salário ainda não caiu.
    expect(orcamento.saldoRealizado).toBe('-1800.00');
  });

  it('mantém no mês do vencimento o que foi pago no mês seguinte', async () => {
    const aluguel = await lancar(ALUGUEL);

    await app.inject({
      method: 'POST',
      url: `/lancamentos/${aluguel.json().id}/baixa`,
      headers: { cookie },
      payload: { dataDaBaixa: '2026-09-03' },
    });

    const agosto = (
      await app.inject({ method: 'GET', url: '/orcamento?mes=2026-08', headers: { cookie } })
    ).json();
    const setembro = (
      await app.inject({ method: 'GET', url: '/orcamento?mes=2026-09', headers: { cookie } })
    ).json();

    // A conta foi assumida em agosto: é ali que ela pertence ao orçamento.
    expect(agosto.saidas.previsto).toBe('1800.00');
    expect(setembro.saidas.previsto).toBe('0.00');
  });

  it('conta os atrasados', async () => {
    await lancar({ ...ALUGUEL, vencimento: '2020-01-10' });

    const orcamento = (
      await app.inject({ method: 'GET', url: '/orcamento?mes=2020-01', headers: { cookie } })
    ).json();

    expect(orcamento.atrasados).toBe(1);
  });

  it('exige sessão', async () => {
    expect((await app.inject({ method: 'GET', url: '/orcamento?mes=2026-08' })).statusCode).toBe(
      401,
    );
  });
});

/**
 * A dívida entre duas contas do sistema: quem deve declara o pagamento, quem recebe
 * confirma. É o único ponto do sistema em que uma baixa não vale sozinha.
 */
describe('pagamento pendente de confirmação', () => {
  let cookieDoBruno: string;
  let dividaId: string;

  beforeEach(async () => {
    const { usuario: bruno } = await criarUsuario(app, {
      email: 'bruno@exemplo.com',
      nome: 'Bruno',
    });
    cookieDoBruno = await logar(app, 'bruno@exemplo.com');

    // A ficha do Bruno na agenda da Ana, ligada à conta dele: é o vínculo que faz o Bruno
    // enxergar, na conta dele, a dívida que a Ana lançou no nome dele.
    const ana = await app.prisma.user.findFirstOrThrow({ where: { email: 'ana@exemplo.com' } });
    const ficha = await app.prisma.person.create({
      data: {
        name: 'Bruno',
        ownerId: ana.id,
        spaceId: ana.defaultSpaceId!,
        userId: bruno.id,
      },
    });

    const divida = await lancar({
      direcao: 'RECEIVABLE',
      descricao: 'Churrasco',
      valor: '100.00',
      vencimento: '2026-08-20',
      formaDePagamento: 'CASH',
      pessoaId: ficha.id,
    });

    dividaId = divida.json().id;
  });

  const baixar = (cookieDeQuem: string) =>
    app.inject({
      method: 'POST',
      url: `/lancamentos/${dividaId}/baixa`,
      headers: { cookie: cookieDeQuem },
      payload: { dataDaBaixa: '2026-08-18' },
    });

  const verComoBruno = async () =>
    (
      await app.inject({
        method: 'GET',
        url: '/lancamentos?direcao=PAYABLE&situacao=TODAS',
        headers: { cookie: cookieDoBruno },
      })
    ).json()[0];

  const verComoAna = async () =>
    (
      await app.inject({
        method: 'GET',
        url: '/lancamentos?direcao=RECEIVABLE&situacao=TODAS',
        headers: { cookie },
      })
    ).json()[0];

  it('nasce pendente quando quem deve é que dá a baixa', async () => {
    const resposta = await baixar(cookieDoBruno);

    expect(resposta.json().pagamentos[0].confirmado).toBe(false);
  });

  it('não abate a dívida enquanto não é confirmado', async () => {
    await baixar(cookieDoBruno);

    // O ponto todo: se abatesse, o Bruno quitaria a própria dívida sozinho e o título
    // sumiria da lista de a receber da Ana sem nada ter entrado.
    const comoAna = await verComoAna();
    expect(comoAna.status).toBe('OPEN');
    expect(comoAna.restante).toBe('100.00');
    expect(comoAna.valorLiquidado).toBe('0');
  });

  it('aparece para os dois lados, e só quem recebe pode confirmar', async () => {
    await baixar(cookieDoBruno);

    expect((await verComoBruno()).pagamentos).toHaveLength(1);
    expect((await verComoBruno()).podeConfirmarPagamentos).toBe(false);
    expect((await verComoAna()).podeConfirmarPagamentos).toBe(true);
  });

  it('abate a dívida ao ser confirmado por quem recebe', async () => {
    const pagamentoId = (await baixar(cookieDoBruno)).json().pagamentos[0].id;

    const resposta = await app.inject({
      method: 'POST',
      url: `/lancamentos/${dividaId}/pagamentos/${pagamentoId}/confirmar`,
      headers: { cookie },
    });

    expect(resposta.statusCode).toBe(200);
    expect(resposta.json()).toMatchObject({ status: 'SETTLED', restante: '0.00' });
    expect(resposta.json().pagamentos[0].confirmado).toBe(true);
  });

  it('recusa a confirmação vinda de quem deve', async () => {
    const pagamentoId = (await baixar(cookieDoBruno)).json().pagamentos[0].id;

    const resposta = await app.inject({
      method: 'POST',
      url: `/lancamentos/${dividaId}/pagamentos/${pagamentoId}/confirmar`,
      headers: { cookie: cookieDoBruno },
    });

    // Deixar o devedor confirmar devolveria o problema ao ponto de partida: seria uma
    // baixa de duas etapas feita pela mesma pessoa.
    expect(resposta.statusCode).toBe(422);
    expect((await verComoAna()).status).toBe('OPEN');
  });

  it('já nasce confirmado quando quem recebe é que dá a baixa', async () => {
    const resposta = await baixar(cookie);

    expect(resposta.json().pagamentos[0].confirmado).toBe(true);
    expect(resposta.json().status).toBe('SETTLED');
  });

  it('impede o devedor de declarar o valor cheio duas vezes', async () => {
    await baixar(cookieDoBruno);

    // O teto é o que já foi declarado, e não só o confirmado: sem isso o Bruno encheria
    // a lista de declarações enquanto a Ana não olha.
    const segunda = await baixar(cookieDoBruno);

    expect(segunda.statusCode).toBe(422);
  });

  it('deixa quem recebe recusar, estornando o que não reconhece', async () => {
    await baixar(cookieDoBruno);

    const resposta = await app.inject({
      method: 'DELETE',
      url: `/lancamentos/${dividaId}/baixa`,
      headers: { cookie },
    });

    expect(resposta.statusCode).toBe(200);
    expect(resposta.json().pagamentos).toHaveLength(0);
  });
});

describe('filtro por origem e forma de pagamento', () => {
  it('separa o que veio da fatura do resto', async () => {
    await lancar(ALUGUEL);

    const cartao = await app.inject({
      method: 'POST',
      url: '/cartoes',
      headers: { cookie },
      payload: { nome: 'Nubank', diaDeFechamento: 25, diaDeVencimento: 5 },
    });

    const fatura = await app.inject({
      method: 'GET',
      url: `/cartoes/${cartao.json().id}/faturas?mes=2026-08`,
      headers: { cookie },
    });

    const todos = await listar('PAYABLE', '&mes=2026-08&situacao=TODAS');
    const soFaturas = await listar('PAYABLE', '&mes=2026-08&situacao=TODAS&origem=INVOICE');

    // Sem o filtro, "faturas de cartão R$ X" no dashboard levaria à lista inteira, e o
    // total da tela de destino não bateria com o do card que a pessoa tocou.
    expect(fatura.statusCode).toBe(200);
    expect(todos.json().length).toBeGreaterThan(soFaturas.json().length);
    expect(soFaturas.json().every((item: { origem: string }) => item.origem === 'INVOICE')).toBe(
      true,
    );
  });

  it('aceita uma forma de pagamento ou várias', async () => {
    await lancar(ALUGUEL);
    await lancar({
      ...ALUGUEL,
      descricao: 'Almoço',
      valor: '40.00',
      formaDePagamento: 'MEAL_VOUCHER',
    });
    await lancar({ ...ALUGUEL, descricao: 'Troca', valor: '10.00', formaDePagamento: 'BARTER' });

    const uma = await listar('PAYABLE', '&mes=2026-08&situacao=TODAS&formaDePagamento=CASH');
    const duas = await listar(
      'PAYABLE',
      '&mes=2026-08&situacao=TODAS&formaDePagamento=CASH&formaDePagamento=MEAL_VOUCHER',
    );

    // Uma querystring com um valor só chega como string, e com dois como lista. Exigir a
    // lista faria o link de um filtro só ser recusado.
    expect(uma.json()).toHaveLength(1);
    expect(duas.json()).toHaveLength(2);
  });

  it('recusa origem que não existe', async () => {
    expect((await listar('PAYABLE', '&origem=INVENTADA')).statusCode).toBe(400);
  });
});

describe('dashboard', () => {
  function verDashboard(mes = '2026-08') {
    return app.inject({ method: 'GET', url: `/dashboard?mes=${mes}`, headers: { cookie } });
  }

  it('reúne os dois saldos do mês', async () => {
    await lancar(SALARIO);
    const conta = await lancar(ALUGUEL);

    await app.inject({
      method: 'POST',
      url: `/lancamentos/${conta.json().id}/baixa`,
      headers: { cookie },
      payload: { dataDaBaixa: '2026-08-11' },
    });

    const corpo = (await verDashboard()).json();

    // Previsto é tudo que vence no mês; realizado, só o que se moveu.
    expect(corpo.saldoPrevisto).toMatchObject({ entradas: '5000.00', saidas: '1800.00' });
    expect(corpo.saldoRealizado).toMatchObject({ entradas: '0.00', saidas: '1800.00' });
  });

  it('dá um bloco a cada forma de pagamento, sem agrupar nem repetir', async () => {
    await lancar(ALUGUEL);
    for (const [descricao, valor, forma] of [
      ['Almoço', '40.00', 'MEAL_VOUCHER'],
      ['Streaming', '30.00', 'CREDIT_CARD'],
      ['Troca', '20.00', 'BARTER'],
    ]) {
      await lancar({ ...ALUGUEL, descricao, valor, formaDePagamento: forma });
    }

    const corpo = (await verDashboard()).json();
    const porChave = Object.fromEntries(
      corpo.aPagar.blocos.map((b: { chave: string; total: string }) => [b.chave, b.total]),
    );

    // Cada forma sai de um bolso diferente: o vale só paga o que ele aceita, a permuta não
    // move dinheiro e o cartão só vira dinheiro no vencimento da fatura. Agrupá-las diria
    // que saiu da conta um valor que nunca saiu.
    expect(porChave).toEqual({
      dinheiro: '1800.00',
      vale: '40.00',
      cartao: '30.00',
      permuta: '20.00',
    });

    // E elas particionam a lista: somadas, dão exatamente o total da seção.
    expect(corpo.aPagar.total).toBe('1890.00');
  });

  it('leva o filtro que abre a lista de cada bloco', async () => {
    await lancar(ALUGUEL);

    const corpo = (await verDashboard()).json();

    // O filtro nasce ao lado do número que ele promete; numa tabela de rotas noutro
    // arquivo, ele deixaria de bater no dia em que o recorte mudasse.
    expect(corpo.aPagar.blocos.map((b: { filtro: string }) => b.filtro)).toEqual([
      'dinheiro',
      'vale',
      'cartao',
      'permuta',
    ]);
  });

  it('conta o que venceu sem baixa', async () => {
    await lancar(ALUGUEL);

    expect((await verDashboard()).json().atrasados).toBe(1);
  });
});

describe('observação do lançamento', () => {
  it('guarda e devolve a observação separada da descrição', async () => {
    const criado = await lancar({
      ...ALUGUEL,
      observacao: 'Combinei de pagar em duas vezes com a imobiliária',
    });

    // Separada de propósito: a descrição aparece em lista, busca e relatório, e enfiar o
    // contexto nela faria a busca casar com o texto errado.
    expect(criado.json().descricao).toBe('Aluguel');
    expect(criado.json().observacao).toBe('Combinei de pagar em duas vezes com a imobiliária');
  });

  it('nasce nula e pode ser escrita e apagada depois', async () => {
    const criado = await lancar(ALUGUEL);
    expect(criado.json().observacao).toBeNull();

    const id = criado.json().id;

    const escrita = await app.inject({
      method: 'PATCH',
      url: `/lancamentos/${id}`,
      headers: { cookie },
      payload: { observacao: 'É o do carro do Bruno' },
    });
    expect(escrita.json().observacao).toBe('É o do carro do Bruno');

    const apagada = await app.inject({
      method: 'PATCH',
      url: `/lancamentos/${id}`,
      headers: { cookie },
      payload: { observacao: '' },
    });
    expect(apagada.json().observacao).toBeNull();
  });
});

describe('adiar o título para o mês seguinte', () => {
  function adiar(id: string, payload: Record<string, unknown> = {}) {
    return app.inject({
      method: 'POST',
      url: `/lancamentos/${id}/adiar`,
      headers: { cookie },
      payload,
    });
  }

  it('move o vencimento e registra de que mês veio', async () => {
    const criado = await lancar({ ...ALUGUEL, vencimento: '2026-08-10' });

    const adiado = await adiar(criado.json().id);

    expect(adiado.statusCode).toBe(200);
    // O dia é preservado: uma conta do dia 10 adiada segue vencendo dia 10.
    expect(adiado.json().vencimento).toContain('2026-09-10');
    expect(adiado.json().adiadoDe).toBe('2026-08');
    expect(adiado.json().vezesAdiado).toBe(1);
  });

  it('mantém um título só, e não cria outro no mês seguinte', async () => {
    const criado = await lancar({ ...ALUGUEL, vencimento: '2026-08-10' });

    await adiar(criado.json().id);

    // Dois títulos fariam o mesmo valor aparecer duas vezes num relatório de período longo.
    expect(await app.prisma.obligation.count()).toBe(1);
  });

  it('guarda o mês de origem uma vez só ao adiar de novo', async () => {
    const criado = await lancar({ ...ALUGUEL, vencimento: '2026-08-10' });

    await adiar(criado.json().id);
    const segundo = await adiar(criado.json().id);

    // Continua dizendo de onde a conta veio originalmente, não do último adiamento — é essa
    // informação que responde "há quanto tempo estou empurrando isto".
    expect(segundo.json().adiadoDe).toBe('2026-08');
    expect(segundo.json().vezesAdiado).toBe(2);
    expect(segundo.json().vencimento).toContain('2026-10-10');
  });

  it('usa o último dia quando o mês de destino é mais curto', async () => {
    const criado = await lancar({ ...ALUGUEL, vencimento: '2027-01-31' });

    const adiado = await adiar(criado.json().id);

    // Dia 31 em fevereiro transbordaria para março e a conta mudaria de mês sozinha.
    expect(adiado.json().vencimento).toContain('2027-02-28');
  });

  it('serve ao a receber também: o amigo que vai pagar mês que vem', async () => {
    const criado = await lancar({ ...SALARIO, vencimento: '2026-08-05' });

    const adiado = await adiar(criado.json().id);

    expect(adiado.json().vencimento).toContain('2026-09-05');
    expect(adiado.json().direcao).toBe('RECEIVABLE');
  });

  it('soma o motivo à observação em vez de sobrescrevê-la', async () => {
    const criado = await lancar({
      ...ALUGUEL,
      vencimento: '2026-08-10',
      observacao: 'É o do carro do Bruno',
    });

    const adiado = await adiar(criado.json().id, { motivo: 'Ele pediu para pagar em setembro' });

    expect(adiado.json().observacao).toBe(
      'É o do carro do Bruno\nEle pediu para pagar em setembro',
    );
  });

  it('aceita escolher um mês mais distante', async () => {
    const criado = await lancar({ ...ALUGUEL, vencimento: '2026-08-10' });

    const adiado = await adiar(criado.json().id, { para: '2026-12' });

    expect(adiado.json().vencimento).toContain('2026-12-10');
  });

  it('recusa adiar para trás', async () => {
    const criado = await lancar({ ...ALUGUEL, vencimento: '2026-08-10' });

    const resposta = await adiar(criado.json().id, { para: '2026-07' });

    expect(resposta.statusCode).toBe(422);
    expect(await app.prisma.obligation.findFirstOrThrow()).toMatchObject({ postponedCount: 0 });
  });

  it('recusa adiar o que já teve baixa', async () => {
    const criado = await lancar({ ...ALUGUEL, vencimento: '2026-08-10' });

    await app.inject({
      method: 'POST',
      url: `/lancamentos/${criado.json().id}/baixa`,
      headers: { cookie },
      payload: { dataDaBaixa: '2026-08-10', valorPago: '500.00' },
    });

    // O dinheiro já se moveu: mudar o vencimento depois jogaria um pagamento de agosto no
    // orçamento de setembro.
    const resposta = await adiar(criado.json().id);

    expect(resposta.statusCode).toBe(422);
  });

  it('não expõe título de outro usuário', async () => {
    const criado = await lancar({ ...ALUGUEL, vencimento: '2026-08-10' });

    await criarUsuario(app, { email: 'bruno@exemplo.com' });
    const cookieDoBruno = await logar(app, 'bruno@exemplo.com');

    const resposta = await app.inject({
      method: 'POST',
      url: `/lancamentos/${criado.json().id}/adiar`,
      headers: { cookie: cookieDoBruno },
      payload: {},
    });

    expect(resposta.statusCode).toBe(404);
  });
});

describe('atrasados de meses anteriores na lista do mês', () => {
  function listarCom(direcao: string, mes: string, extra = '') {
    return app.inject({
      method: 'GET',
      url: `/lancamentos?direcao=${direcao}&mes=${mes}${extra}`,
      headers: { cookie },
    });
  }

  it('não traz o mês anterior sem pedir', async () => {
    await lancar({ ...ALUGUEL, vencimento: '2026-08-10' });

    // O padrão segue estrito: é o recorte de que o orçamento depende, onde uma conta de
    // agosto no previsto de setembro somaria o mesmo valor duas vezes no ano.
    const setembro = await listarCom('PAYABLE', '2026-09');

    expect(setembro.json()).toHaveLength(0);
  });

  it('traz o que venceu antes e segue sem baixa quando pedido', async () => {
    await lancar({ ...ALUGUEL, vencimento: '2026-08-10' });
    await lancar({ ...ALUGUEL, descricao: 'Internet', vencimento: '2026-09-15' });

    const setembro = await listarCom('PAYABLE', '2026-09', '&incluirAtrasados=true');

    expect(setembro.json().map((item: { descricao: string }) => item.descricao)).toEqual([
      'Aluguel',
      'Internet',
    ]);
  });

  it('deixa de trazer o atrasado depois da baixa', async () => {
    const criado = await lancar({ ...ALUGUEL, vencimento: '2026-08-10' });

    await app.inject({
      method: 'POST',
      url: `/lancamentos/${criado.json().id}/baixa`,
      headers: { cookie },
      payload: { dataDaBaixa: '2026-09-02' },
    });

    const setembro = await listarCom('PAYABLE', '2026-09', '&incluirAtrasados=true');

    expect(setembro.json()).toHaveLength(0);
  });

  it('não arrasta o histórico pago dos meses anteriores com situacao=TODAS', async () => {
    const pago = await lancar({
      ...ALUGUEL,
      descricao: 'Aluguel de julho',
      vencimento: '2026-07-10',
    });
    await app.inject({
      method: 'POST',
      url: `/lancamentos/${pago.json().id}/baixa`,
      headers: { cookie },
      payload: { dataDaBaixa: '2026-07-10' },
    });

    await lancar({ ...ALUGUEL, descricao: 'Aluguel de agosto', vencimento: '2026-08-10' });

    // O ramo dos anteriores é restrito a aberto dentro dele mesmo. Sem isso, `TODAS` abriria
    // setembro com o histórico inteiro de contas já pagas.
    const setembro = await listarCom('PAYABLE', '2026-09', '&incluirAtrasados=true&situacao=TODAS');

    expect(setembro.json().map((item: { descricao: string }) => item.descricao)).toEqual([
      'Aluguel de agosto',
    ]);
  });

  it('não traz atrasado nenhum em situacao=BAIXADAS', async () => {
    await lancar({ ...ALUGUEL, vencimento: '2026-08-10' });

    // Atrasado é, por definição, o que não teve baixa: a seção não existe neste recorte.
    const setembro = await listarCom(
      'PAYABLE',
      '2026-09',
      '&incluirAtrasados=true&situacao=BAIXADAS',
    );

    expect(setembro.json()).toHaveLength(0);
  });

  it('vale para o a receber também', async () => {
    await lancar({ ...SALARIO, descricao: 'Bruno me deve', vencimento: '2026-08-05' });

    const setembro = await listarCom('RECEIVABLE', '2026-09', '&incluirAtrasados=true');

    expect(setembro.json().map((item: { descricao: string }) => item.descricao)).toEqual([
      'Bruno me deve',
    ]);
  });

  it('respeita o filtro de forma de pagamento junto', async () => {
    await lancar({ ...ALUGUEL, vencimento: '2026-08-10', formaDePagamento: 'CASH' });
    await lancar({
      ...ALUGUEL,
      descricao: 'Vale',
      vencimento: '2026-08-11',
      formaDePagamento: 'MEAL_VOUCHER',
    });

    const setembro = await listarCom(
      'PAYABLE',
      '2026-09',
      '&incluirAtrasados=true&formaDePagamento=MEAL_VOUCHER',
    );

    expect(setembro.json().map((item: { descricao: string }) => item.descricao)).toEqual(['Vale']);
  });

  it('o orçamento do mês segue sem os atrasados', async () => {
    await lancar({ ...ALUGUEL, vencimento: '2026-08-10' });

    const orcamento = await app.inject({
      method: 'GET',
      url: '/orcamento?mes=2026-09',
      headers: { cookie },
    });

    // O mês é delimitado pelo vencimento, e é isso que faz o total do ano fechar.
    expect(orcamento.json().saidas.previsto).toBe('0.00');
  });

  it('o adiado sai dos atrasados e entra no mês de destino', async () => {
    const criado = await lancar({ ...ALUGUEL, vencimento: '2026-08-10' });

    const antes = await listarCom('PAYABLE', '2026-09', '&incluirAtrasados=true');
    expect(antes.json()).toHaveLength(1);
    expect(antes.json()[0].vencimento).toContain('2026-08-10');

    await app.inject({
      method: 'POST',
      url: `/lancamentos/${criado.json().id}/adiar`,
      headers: { cookie },
      payload: { para: '2026-09' },
    });

    // Adiar é o caminho que a seção de atrasados oferece: a conta deixa de ser dívida
    // esquecida e passa a vencer no mês que a pessoa está olhando.
    const depois = await listarCom('PAYABLE', '2026-09', '&incluirAtrasados=true');
    expect(depois.json()).toHaveLength(1);
    expect(depois.json()[0].vencimento).toContain('2026-09-10');
  });
});

describe('editar a contraparte do título', () => {
  async function pessoa(nome: string) {
    const criada = await app.inject({
      method: 'POST',
      url: '/pessoas',
      headers: { cookie },
      payload: { nome },
    });

    return criada.json().id as string;
  }

  it('devolve a ficha da contraparte, e não só o nome', async () => {
    const bruno = await pessoa('Bruno');
    const criado = await lancar({
      ...SALARIO,
      descricao: 'Empréstimo',
      contraparte: undefined,
      pessoaId: bruno,
    });

    // Sem o id, a tela de edição não tem como abrir o seletor já preenchido: o nome sozinho
    // não diz qual ficha é, e salvar apagaria o vínculo de quem só quis mudar a descrição.
    expect(criado.json().contraparteId).toBe(bruno);
    expect(criado.json().contraparte).toBe('Bruno');
  });

  it('não inventa ficha para contraparte que é só texto', async () => {
    const criado = await lancar({ ...SALARIO, contraparte: 'Empresa X' });

    expect(criado.json().contraparteId).toBeNull();
    expect(criado.json().contraparte).toBe('Empresa X');
  });

  it('troca a pessoa de um a receber', async () => {
    const bruno = await pessoa('Bruno');
    const carla = await pessoa('Carla');
    const criado = await lancar({
      ...SALARIO,
      descricao: 'Empréstimo',
      contraparte: undefined,
      pessoaId: bruno,
    });

    const atualizado = await app.inject({
      method: 'PATCH',
      url: `/lancamentos/${criado.json().id}`,
      headers: { cookie },
      payload: { pessoaId: carla },
    });

    expect(atualizado.json().contraparteId).toBe(carla);
    expect(atualizado.json().contraparte).toBe('Carla');
  });

  it('escolher alguém da agenda substitui o rótulo escrito à mão', async () => {
    const carla = await pessoa('Carla');
    // `SALARIO` nasce com a contraparte "Empresa X", que é texto solto e não ficha nenhuma.
    const criado = await lancar(SALARIO);
    expect(criado.json().contraparte).toBe('Empresa X');

    const atualizado = await app.inject({
      method: 'PATCH',
      url: `/lancamentos/${criado.json().id}`,
      headers: { cookie },
      payload: { pessoaId: carla },
    });

    // Sem limpar o rótulo, a lista seguiria mostrando "Empresa X" depois de a conta passar
    // para a Carla, e a troca pareceria não ter funcionado.
    expect(atualizado.json().contraparte).toBe('Carla');
    expect(atualizado.json().contraparteId).toBe(carla);
  });

  it('respeita o rótulo quando ele vem no mesmo PATCH', async () => {
    const carla = await pessoa('Carla');
    const criado = await lancar(SALARIO);

    const atualizado = await app.inject({
      method: 'PATCH',
      url: `/lancamentos/${criado.json().id}`,
      headers: { cookie },
      payload: { pessoaId: carla, contraparte: 'Carla (setor financeiro)' },
    });

    expect(atualizado.json().contraparte).toBe('Carla (setor financeiro)');
    expect(atualizado.json().contraparteId).toBe(carla);
  });

  it('troca a pessoa de um a pagar, mexendo no lado certo da obrigação', async () => {
    const bruno = await pessoa('Bruno');
    const criado = await lancar({ ...ALUGUEL, descricao: 'Devo ao Bruno' });

    const atualizado = await app.inject({
      method: 'PATCH',
      url: `/lancamentos/${criado.json().id}`,
      headers: { cookie },
      payload: { pessoaId: bruno },
    });

    // Num a pagar eu sou o devedor, então a contraparte é o credor. Escrever no lado errado
    // faria a conta virar dívida de outra pessoa comigo.
    expect(atualizado.json().direcao).toBe('PAYABLE');
    expect(atualizado.json().contraparteId).toBe(bruno);

    const obrigacao = await app.prisma.obligation.findFirstOrThrow({
      where: { id: criado.json().id },
    });
    expect(obrigacao.creditorId).toBe(bruno);
  });

  it('mantém a contraparte quando o PATCH não fala dela', async () => {
    const bruno = await pessoa('Bruno');
    const criado = await lancar({ ...SALARIO, descricao: 'Empréstimo', pessoaId: bruno });

    const atualizado = await app.inject({
      method: 'PATCH',
      url: `/lancamentos/${criado.json().id}`,
      headers: { cookie },
      payload: { descricao: 'Empréstimo de junho' },
    });

    expect(atualizado.json().contraparteId).toBe(bruno);
  });

  it('recusa pessoa de outro usuário', async () => {
    const criado = await lancar({ ...SALARIO, descricao: 'Empréstimo' });

    await criarUsuario(app, { email: 'bruno@exemplo.com' });
    const cookieDoBruno = await logar(app, 'bruno@exemplo.com');
    const alheia = await app.inject({
      method: 'POST',
      url: '/pessoas',
      headers: { cookie: cookieDoBruno },
      payload: { nome: 'Pessoa do Bruno' },
    });

    const resposta = await app.inject({
      method: 'PATCH',
      url: `/lancamentos/${criado.json().id}`,
      headers: { cookie },
      payload: { pessoaId: alheia.json().id },
    });

    expect(resposta.statusCode).toBe(404);
  });
});

/**
 * Excluir a conta de um mês não podia ser um botão que responde 200 e não muda nada.
 *
 * `gerarParcelasDoMes` é idempotente pelo único `(recurrenceId, referenceMonth)` somado a
 * `skipDuplicates`. Apagar a obrigação apagava justamente a marca que impede a recriação: a
 * linha sumia do banco e voltava na próxima abertura da lista.
 */
describe('excluir a parcela de uma recorrência', () => {
  const INTERNET = {
    direcao: 'PAYABLE',
    descricao: 'Internet',
    valor: '125.00',
    diaDoVencimento: 5,
    formaDePagamento: 'CASH',
    inicioEm: '2026-08',
  };

  function listar(mes: string) {
    return app.inject({
      method: 'GET',
      url: `/lancamentos?direcao=PAYABLE&mes=${mes}&situacao=TODAS`,
      headers: { cookie },
    });
  }

  async function materializar(mes: string) {
    await app.inject({ method: 'GET', url: `/orcamento?mes=${mes}`, headers: { cookie } });
  }

  it('some do mês e não volta na próxima abertura da lista', async () => {
    await app.inject({
      method: 'POST',
      url: '/recorrencias',
      headers: { cookie },
      payload: INTERNET,
    });

    await materializar('2026-08');

    const alvo = listar('2026-08').then((resposta) =>
      resposta.json().find((item: { descricao: string }) => item.descricao === 'Internet'),
    );

    const excluida = await alvo;

    expect(excluida).toBeDefined();

    const resposta = await app.inject({
      method: 'DELETE',
      url: `/lancamentos/${excluida.id}`,
      headers: { cookie },
    });

    expect(resposta.statusCode).toBe(200);

    // A materialização roda de novo, como roda a cada abertura de tela.
    await materializar('2026-08');

    expect((await listar('2026-08')).json()).toEqual([]);
  });

  it('não encerra a recorrência: o mês seguinte continua nascendo', async () => {
    await app.inject({
      method: 'POST',
      url: '/recorrencias',
      headers: { cookie },
      payload: INTERNET,
    });

    await materializar('2026-08');

    const agosto = (await listar('2026-08'))
      .json()
      .find((item: { descricao: string }) => item.descricao === 'Internet');

    await app.inject({
      method: 'DELETE',
      url: `/lancamentos/${agosto.id}`,
      headers: { cookie },
    });

    await materializar('2026-09');

    expect(
      (await listar('2026-09')).json().map((item: { descricao: string }) => item.descricao),
    ).toContain('Internet');
  });

  it('a linha projetada da fatura também não volta', async () => {
    const cartao = await app.inject({
      method: 'POST',
      url: '/cartoes',
      headers: { cookie },
      payload: { nome: 'Nubank', diaDeFechamento: 25, diaDeVencimento: 5, compartilhado: true },
    });

    await app.inject({
      method: 'POST',
      url: '/recorrencias',
      headers: { cookie },
      payload: { ...INTERNET, descricao: 'Cortar cabelo', cartaoId: cartao.json().id },
    });

    await materializar('2026-08');

    const projetada = await app.prisma.invoiceEntry.findFirstOrThrow({
      where: { description: 'Cortar cabelo' },
      select: { id: true, projected: true },
    });

    expect(projetada.projected).toBe(true);

    const resposta = await app.inject({
      method: 'DELETE',
      url: `/faturas/lancamentos/${projetada.id}`,
      headers: { cookie },
    });

    expect(resposta.statusCode).toBe(200);

    // A projeção também é idempotente pelo único (fatura, recorrência): sem a marca de
    // pular, abrir o orçamento de novo recriava a linha.
    await materializar('2026-08');

    expect(await app.prisma.invoiceEntry.count({ where: { description: 'Cortar cabelo' } })).toBe(
      0,
    );

    // E o mês seguinte segue nascendo: excluir a de agosto não encerra a assinatura.
    await materializar('2026-09');

    expect(await app.prisma.invoiceEntry.count({ where: { description: 'Cortar cabelo' } })).toBe(
      1,
    );
  });

  it('recusa excluir depois da baixa', async () => {
    await app.inject({
      method: 'POST',
      url: '/recorrencias',
      headers: { cookie },
      payload: INTERNET,
    });

    await materializar('2026-08');

    const conta = (await listar('2026-08'))
      .json()
      .find((item: { descricao: string }) => item.descricao === 'Internet');

    await app.inject({
      method: 'POST',
      url: `/lancamentos/${conta.id}/baixa`,
      headers: { cookie },
      payload: { dataDaBaixa: '2026-08-05' },
    });

    const resposta = await app.inject({
      method: 'DELETE',
      url: `/lancamentos/${conta.id}`,
      headers: { cookie },
    });

    // Apagar depois da baixa sumiria com o registro de um dinheiro que trocou de mãos.
    expect(resposta.statusCode).toBe(422);
    expect((await listar('2026-08')).json()).toHaveLength(1);
  });
});
