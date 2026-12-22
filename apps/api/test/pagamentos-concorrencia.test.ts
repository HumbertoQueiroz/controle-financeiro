import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { limparBanco } from './db.js';
import { criarApp, criarUsuario, logar, type App } from './helpers.js';

/**
 * Achados da rodada 4 do QA: concorrência nos caminhos de pagamento, quitação por
 * participante com declaração pendente, o nome da ficha "Eu" e o "Atrasado" de hoje.
 *
 * As corridas são `Promise.all` de vários `app.inject` — o mesmo processo, mas transações de
 * verdade no Postgres, cada uma numa conexão do pool. Repetidas num laço para pegar a janela.
 */
let app: App;

beforeEach(async () => {
  await limparBanco();
  app = await criarApp();
});

afterEach(() => app.close());

const hoje = new Date().toISOString().slice(0, 10);
const periodo = hoje.slice(0, 7);
const VOLTAS = 10;

type Papel = 'OWNER' | 'EDITOR' | 'COLLABORATOR' | 'VIEWER';

async function casa() {
  const criado = await criarUsuario(app, { nome: 'Humberto', email: 'humberto@exemplo.com' });
  const cookie = await logar(app, 'humberto@exemplo.com');
  const espacoId = criado.espaco.id;
  const h = { cookie };

  const membro = async (nome: string, email: string, papel: Papel) => {
    const outro = await criarUsuario(app, { nome, email });
    await app.prisma.member.create({
      data: { spaceId: espacoId, userId: outro.usuario.id, role: papel },
    });
    const ficha = await app.prisma.person.create({
      data: {
        name: nome,
        email,
        ownerId: outro.usuario.id,
        userId: outro.usuario.id,
        spaceId: espacoId,
      },
    });
    const c = await logar(app, email);

    return { ...outro, ficha, headers: { cookie: c, 'x-espaco': espacoId } };
  };

  const ana = await membro('Ana', 'ana@exemplo.com', 'EDITOR');
  const semConta = (nome: string) =>
    app.prisma.person.create({
      data: { name: nome, ownerId: criado.usuario.id, spaceId: espacoId },
    });
  const tia = await semConta('Tia');
  const amigo = await semConta('Amigo');
  const fichaDoHumberto = await app.prisma.person.findFirstOrThrow({
    where: { userId: criado.usuario.id, spaceId: espacoId },
  });

  /** Um grupo novo com todos dentro e um rolê hoje: cada volta do laço tem o seu período. */
  const novoGrupo = async () => {
    const grupo = await app.inject({
      method: 'POST',
      url: '/grupos',
      headers: h,
      payload: { nome: `Grupo ${Math.random().toString(36).slice(2, 8)}` },
    });
    const grupoId = grupo.json().id as string;

    for (const pessoaId of [ana.ficha.id, tia.id, amigo.id]) {
      await app.inject({
        method: 'POST',
        url: `/grupos/${grupoId}/membros`,
        headers: h,
        payload: { pessoaId },
      });
    }

    const role = await app.inject({
      method: 'POST',
      url: `/grupos/${grupoId}/roles`,
      headers: h,
      payload: { nome: 'Almoço', data: hoje },
    });
    const roleId = role.json().id as string;

    const despesa = async (
      headers: Record<string, string>,
      valor: string,
      pagantePessoaId: string,
      participantes: string[],
    ) => {
      const resposta = await app.inject({
        method: 'POST',
        url: `/roles/${roleId}/despesas`,
        headers,
        payload: {
          descricao: 'Despesa',
          valor,
          formaDePagamento: 'CASH',
          pagantePessoaId,
          participantes,
        },
      });
      expect(resposta.statusCode).toBe(201);

      return resposta.json().id as string;
    };

    const fechar = (headers: Record<string, string>) =>
      app.inject({
        method: 'POST',
        url: `/grupos/${grupoId}/fechamento`,
        headers,
        payload: { periodo },
      });

    const status = async () =>
      (
        await app.prisma.settlement.findUniqueOrThrow({
          where: { groupId_period: { groupId: grupoId, period: periodo } },
        })
      ).status;

    return { grupoId, despesa, fechar, status };
  };

  return { h, espacoId, ana, tia, amigo, fichaDoHumberto, membro, novoGrupo };
}

/** As obrigações de uma despesa, por devedor. */
async function obrigacoesDaDespesa(despesaId: string) {
  const cotas = await app.prisma.expenseShare.findMany({
    where: { expenseId: despesaId },
    select: { id: true },
  });

  return app.prisma.obligation.findMany({
    where: { originType: 'GROUP_EXPENSE', originId: { in: cotas.map((cota) => cota.id) } },
    include: { payments: true },
  });
}

function baixa(id: string, headers: Record<string, string>) {
  return app.inject({
    method: 'POST',
    url: `/lancamentos/${id}/baixa`,
    headers,
    payload: { dataDaBaixa: hoje },
  });
}

function somaDosPagamentos(pagamentos: { amount: { toString(): string } }[]) {
  return pagamentos.reduce((soma, pagamento) => soma + Number(pagamento.amount.toString()), 0);
}

describe('achados do QA da família (rodada 4) — concorrência nos pagamentos', () => {
  it('três baixas simultâneas do mesmo título gravam um pagamento (EXP-022)', async () => {
    const c = await casa();
    const g = await c.novoGrupo();

    for (let volta = 0; volta < VOLTAS; volta++) {
      const despesaId = await g.despesa(c.h, '60.00', c.fichaDoHumberto.id, [
        c.fichaDoHumberto.id,
        c.ana.ficha.id,
      ]);
      const [obrigacao] = await obrigacoesDaDespesa(despesaId);

      const respostas = await Promise.all([
        baixa(obrigacao!.id, c.h),
        baixa(obrigacao!.id, c.h),
        baixa(obrigacao!.id, c.h),
      ]);

      expect(respostas.map((resposta) => resposta.statusCode).sort()).toEqual([200, 422, 422]);
      const recusa = respostas.find((resposta) => resposta.statusCode === 422)!;
      expect(recusa.json().mensagem).toMatch(/já teve baixa|Já existe pagamento declarado/);

      const [depois] = await obrigacoesDaDespesa(despesaId);
      expect(depois!.payments).toHaveLength(1);
      expect(somaDosPagamentos(depois!.payments)).toBe(30);
    }
  });

  it('duplo clique de quem deve em "Registrar baixa" declara uma vez só (INI-001)', async () => {
    const c = await casa();
    const g = await c.novoGrupo();

    for (let volta = 0; volta < VOLTAS; volta++) {
      const despesaId = await g.despesa(c.h, '20.00', c.fichaDoHumberto.id, [
        c.fichaDoHumberto.id,
        c.ana.ficha.id,
      ]);
      const [obrigacao] = await obrigacoesDaDespesa(despesaId);

      const respostas = await Promise.all([
        baixa(obrigacao!.id, c.ana.headers),
        baixa(obrigacao!.id, c.ana.headers),
      ]);

      expect(respostas.map((resposta) => resposta.statusCode).sort()).toEqual([200, 422]);
      const [depois] = await obrigacoesDaDespesa(despesaId);
      expect(depois!.payments).toHaveLength(1);
      expect(depois!.payments[0]!.confirmed).toBe(false);
    }
  });

  it('baixa avulsa durante o fechamento do grupo não soma ao acerto (EXP-022)', async () => {
    const c = await casa();
    const g = await c.novoGrupo();

    for (let volta = 0; volta < VOLTAS; volta++) {
      const despesaId = await g.despesa(c.h, '100.00', c.fichaDoHumberto.id, [
        c.fichaDoHumberto.id,
        c.ana.ficha.id,
      ]);
      const [obrigacao] = await obrigacoesDaDespesa(despesaId);

      const [fechar, daAna] = await Promise.all([
        g.fechar(c.h),
        baixa(obrigacao!.id, c.ana.headers),
      ]);

      expect(fechar.statusCode).toBe(201);
      expect([200, 422]).toContain(daAna.statusCode);

      const [depois] = await obrigacoesDaDespesa(despesaId);
      expect(depois!.status).toBe('SETTLED');
      expect(somaDosPagamentos(depois!.payments)).toBe(50);
      expect(depois!.payments.every((pagamento) => pagamento.confirmed)).toBe(true);
    }
  });

  it('excluir a despesa e dar baixa ao mesmo tempo: nunca os dois com sucesso, nunca 500 (EXP-023)', async () => {
    const c = await casa();
    const g = await c.novoGrupo();

    for (let volta = 0; volta < VOLTAS; volta++) {
      const despesaId = await g.despesa(c.h, '100.00', c.fichaDoHumberto.id, [
        c.fichaDoHumberto.id,
        c.ana.ficha.id,
      ]);
      const [obrigacao] = await obrigacoesDaDespesa(despesaId);

      const [daAna, excluir] = await Promise.all([
        baixa(obrigacao!.id, c.ana.headers),
        app.inject({ method: 'DELETE', url: `/despesas/${despesaId}`, headers: c.h }),
      ]);
      const codigos = [daAna.statusCode, excluir.statusCode];

      expect(codigos).not.toContain(500);

      if (excluir.statusCode === 200) {
        // A exclusão venceu: a baixa não achou mais o título.
        expect(daAna.statusCode).toBe(404);
        expect(daAna.json().mensagem).toBe('Lançamento não encontrado');
        expect(await obrigacoesDaDespesa(despesaId)).toHaveLength(0);
      } else {
        // A baixa venceu: a exclusão vê o pagamento e recusa.
        expect(codigos).toEqual([200, 422]);
        expect(excluir.json().mensagem).toContain('Estorne o pagamento antes');
        const [depois] = await obrigacoesDaDespesa(despesaId);
        expect(depois!.payments).toHaveLength(1);
      }
    }
  });

  it('duas baixas simultâneas que quitam as últimas obrigações fecham o período (EXP-024)', async () => {
    const c = await casa();

    for (let volta = 0; volta < VOLTAS; volta++) {
      const g = await c.novoGrupo();
      const doHumberto = await g.despesa(c.h, '90.00', c.fichaDoHumberto.id, [
        c.fichaDoHumberto.id,
        c.tia.id,
        c.amigo.id,
      ]);
      await g.despesa(c.ana.headers, '40.00', c.ana.ficha.id, [c.ana.ficha.id, c.tia.id]);
      // A Ana fecha a parte dela: o período fica OPEN com as duas do Humberto abertas.
      expect((await g.fechar(c.ana.headers)).statusCode).toBe(201);
      expect(await g.status()).toBe('OPEN');

      const [primeira, segunda] = await obrigacoesDaDespesa(doHumberto);
      const respostas = await Promise.all([baixa(primeira!.id, c.h), baixa(segunda!.id, c.h)]);

      expect(respostas.map((resposta) => resposta.statusCode)).toEqual([200, 200]);
      expect(await g.status()).toBe('CLOSED');
    }
  });

  it('estorno simultâneo à baixa de outra obrigação reabre o período (EXP-024)', async () => {
    const c = await casa();

    for (let volta = 0; volta < VOLTAS; volta++) {
      const g = await c.novoGrupo();
      const doHumberto = await g.despesa(c.h, '90.00', c.fichaDoHumberto.id, [
        c.fichaDoHumberto.id,
        c.tia.id,
        c.amigo.id,
      ]);
      await g.despesa(c.ana.headers, '40.00', c.ana.ficha.id, [c.ana.ficha.id, c.tia.id]);
      expect((await g.fechar(c.ana.headers)).statusCode).toBe(201);

      const [quitada, aberta] = await obrigacoesDaDespesa(doHumberto);
      expect((await baixa(quitada!.id, c.h)).statusCode).toBe(200);
      expect(await g.status()).toBe('OPEN');

      const respostas = await Promise.all([
        baixa(aberta!.id, c.h),
        app.inject({ method: 'DELETE', url: `/lancamentos/${quitada!.id}/baixa`, headers: c.h }),
      ]);

      expect(respostas.map((resposta) => resposta.statusCode)).toEqual([200, 200]);
      // Sobra a obrigação estornada aberta: o período não pode ficar fechado.
      expect(await g.status()).toBe('OPEN');
    }
  });
});

describe('achados do QA da família (rodada 4) — quitação por participante', () => {
  function lancar(
    headers: Record<string, string>,
    direcao: string,
    valor: string,
    pessoaId: string,
  ) {
    return app.inject({
      method: 'POST',
      url: '/lancamentos',
      headers,
      payload: {
        direcao,
        descricao: `${direcao} ${valor}`,
        valor,
        vencimento: hoje,
        formaDePagamento: 'CASH',
        pessoaId,
      },
    });
  }

  it('quem recebe confirma a declaração pendente em vez de duplicar (EXP-025)', async () => {
    const c = await casa();
    // A Ana deve 50 ao Humberto e declara que pagou: fica pendente.
    const devo = await lancar(c.ana.headers, 'PAYABLE', '50.00', c.fichaDoHumberto.id);
    const id = devo.json().id as string;
    expect((await baixa(id, c.ana.headers)).statusCode).toBe(200);

    const tela = await app.inject({
      method: 'GET',
      url: `/participantes/${c.ana.ficha.id}/fechamento?mes=${periodo}`,
      headers: c.h,
    });
    // Do lado de quem recebe o título é quitável (há o que confirmar), mas não soma ao acerto.
    expect(tela.json().aReceber[0]).toMatchObject({
      aguardandoConfirmacao: false,
      restanteNoAcerto: '0.00',
    });
    expect(tela.json().totalAReceber).toBe('0.00');

    const quitar = await app.inject({
      method: 'POST',
      url: `/participantes/${c.ana.ficha.id}/fechamento/quitar`,
      headers: c.h,
      payload: { mes: periodo, dataDaQuitacao: hoje, lancamentosIds: [id] },
    });
    expect(quitar.statusCode).toBe(200);

    const depois = await app.prisma.obligation.findUniqueOrThrow({
      where: { id },
      include: { payments: true },
    });
    expect(depois.status).toBe('SETTLED');
    expect(depois.payments).toHaveLength(1);
    expect(depois.payments[0]!.confirmed).toBe(true);
    expect(somaDosPagamentos(depois.payments)).toBe(50);
  });

  it('quem deve e já declarou não fica preso no "mudou": o título é ignorado (EXP-025)', async () => {
    const c = await casa();
    const devo = await lancar(c.ana.headers, 'PAYABLE', '50.00', c.fichaDoHumberto.id);
    const meDeve = await lancar(c.ana.headers, 'RECEIVABLE', '30.00', c.fichaDoHumberto.id);
    const idDevo = devo.json().id as string;
    const idMeDeve = meDeve.json().id as string;
    expect((await baixa(idDevo, c.ana.headers)).statusCode).toBe(200);

    const tela = await app.inject({
      method: 'GET',
      url: `/participantes/${c.fichaDoHumberto.id}/fechamento?mes=${periodo}`,
      headers: c.ana.headers,
    });
    expect(tela.statusCode).toBe(200);
    expect(tela.json().aPagar[0]).toMatchObject({
      id: idDevo,
      aguardandoConfirmacao: true,
      restanteNoAcerto: '0.00',
    });
    expect(tela.json()).toMatchObject({
      totalAPagar: '0.00',
      totalAReceber: '30.00',
      saldo: '30.00',
    });

    // A tela velha ainda manda os dois marcados: o declarado fica de fora, o resto quita.
    const quitar = await app.inject({
      method: 'POST',
      url: `/participantes/${c.fichaDoHumberto.id}/fechamento/quitar`,
      headers: c.ana.headers,
      payload: { mes: periodo, dataDaQuitacao: hoje, lancamentosIds: [idDevo, idMeDeve] },
    });
    expect(quitar.statusCode).toBe(200);
    expect(quitar.json().quitados).toBe(1);

    expect(await app.prisma.payment.count({ where: { obligationId: idDevo } })).toBe(1);
    const recebido = await app.prisma.obligation.findUniqueOrThrow({ where: { id: idMeDeve } });
    expect(recebido.status).toBe('SETTLED');

    // Só o declarado selecionado: 422 com frase, sem gravar nada.
    const soODeclarado = await app.inject({
      method: 'POST',
      url: `/participantes/${c.fichaDoHumberto.id}/fechamento/quitar`,
      headers: c.ana.headers,
      payload: { mes: periodo, dataDaQuitacao: hoje, lancamentosIds: [idDevo] },
    });
    expect(soODeclarado.statusCode).toBe(422);
    expect(soODeclarado.json().mensagem).toContain('aguardam a confirmação de quem recebe');
  });

  it('obrigação de grupo com acerto pendente: quem recebe quita sem duplicar (EXP-025)', async () => {
    const c = await casa();
    const g = await c.novoGrupo();
    const despesaId = await g.despesa(c.h, '100.00', c.fichaDoHumberto.id, [
      c.fichaDoHumberto.id,
      c.ana.ficha.id,
    ]);
    // A Ana fecha a parte dela: o acerto de 50 fica pendente.
    expect((await g.fechar(c.ana.headers)).statusCode).toBe(201);
    const [obrigacao] = await obrigacoesDaDespesa(despesaId);

    const quitar = await app.inject({
      method: 'POST',
      url: `/participantes/${c.ana.ficha.id}/fechamento/quitar`,
      headers: c.h,
      payload: { mes: periodo, dataDaQuitacao: hoje, lancamentosIds: [obrigacao!.id] },
    });
    expect(quitar.statusCode).toBe(200);

    const [depois] = await obrigacoesDaDespesa(despesaId);
    expect(depois!.status).toBe('SETTLED');
    expect(depois!.payments).toHaveLength(1);
    expect(depois!.payments[0]!.confirmed).toBe(true);
    expect(await g.status()).toBe('CLOSED');
  });

  it('quitação simultânea ao fechamento do grupo e à baixa não paga em dobro (EXP-022 / EXP-025)', async () => {
    const c = await casa();

    for (let volta = 0; volta < VOLTAS; volta++) {
      const g = await c.novoGrupo();
      const despesaId = await g.despesa(c.h, '100.00', c.fichaDoHumberto.id, [
        c.fichaDoHumberto.id,
        c.ana.ficha.id,
      ]);
      const [obrigacao] = await obrigacoesDaDespesa(despesaId);

      const respostas = await Promise.all([
        g.fechar(c.h),
        baixa(obrigacao!.id, c.ana.headers),
        app.inject({
          method: 'POST',
          url: `/participantes/${c.ana.ficha.id}/fechamento/quitar`,
          headers: c.h,
          payload: { mes: periodo, dataDaQuitacao: hoje, lancamentosIds: [obrigacao!.id] },
        }),
      ]);

      expect(respostas.map((resposta) => resposta.statusCode)).not.toContain(500);
      const [depois] = await obrigacoesDaDespesa(despesaId);
      expect(depois!.status).toBe('SETTLED');
      expect(somaDosPagamentos(depois!.payments)).toBe(50);
    }
  });
});

describe('achados do QA da família (rodada 4) — nome, papel e vencimento', () => {
  it('ficha "Eu" vinculada a e-mail de fora da casa não revela o nome da conta (EXP-026)', async () => {
    const c = await casa();
    await criarUsuario(app, { nome: 'Zé Nome Privado', email: 'ze@exemplo.com' });

    const ficha = await app.inject({
      method: 'POST',
      url: '/pessoas',
      headers: c.h,
      payload: { nome: 'Eu' },
    });
    expect(ficha.statusCode).toBe(201);

    const vinculo = await app.inject({
      method: 'POST',
      url: `/pessoas/${ficha.json().id}/vinculo`,
      headers: c.h,
      payload: { email: 'ze@exemplo.com' },
    });
    expect(vinculo.statusCode).toBe(200);
    expect(vinculo.json().nome).toBe('Pessoa sem nome');

    for (const headers of [c.h, c.ana.headers]) {
      const pessoas = await app.inject({ method: 'GET', url: '/pessoas', headers });
      expect(pessoas.body).not.toContain('Zé Nome Privado');
    }

    // O membro da casa continua aparecendo pelo nome da conta (EXP-019).
    await app.prisma.person.update({ where: { id: c.ana.ficha.id }, data: { name: 'Eu' } });
    const vistaPeloDono = await app.inject({ method: 'GET', url: '/pessoas', headers: c.h });
    expect(
      vistaPeloDono.json().find((pessoa: { id: string }) => pessoa.id === c.ana.ficha.id).nome,
    ).toBe('Ana');
  });

  it('leitor recebe 403 com frase ao quitar e ao mexer na agenda do fechamento (INI-003)', async () => {
    const c = await casa();
    const leitor = await c.membro('Leo', 'leo@exemplo.com', 'VIEWER');

    const agenda = await app.inject({
      method: 'PUT',
      url: `/participantes/${c.fichaDoHumberto.id}/fechamento/agenda`,
      headers: leitor.headers,
      payload: { ativa: true, diaDoMes: 5 },
    });
    const quitar = await app.inject({
      method: 'POST',
      url: `/participantes/${c.fichaDoHumberto.id}/fechamento/quitar`,
      headers: leitor.headers,
      payload: {
        mes: periodo,
        dataDaQuitacao: hoje,
        lancamentosIds: ['00000000-0000-4000-8000-000000000000'],
      },
    });

    for (const resposta of [agenda, quitar]) {
      expect(resposta.statusCode).toBe(403);
      expect(resposta.json().mensagem).toBe('Seu papel neste espaço não permite esta ação');
    }
  });

  it('conta que vence hoje não está atrasada; a de ontem está (INI-005)', async () => {
    const c = await casa();
    const ontem = new Date(Date.now() - 86_400_000).toISOString().slice(0, 10);

    for (const [vencimento, descricao] of [
      [hoje, 'Vence hoje'],
      [ontem, 'Venceu ontem'],
    ]) {
      const criada = await app.inject({
        method: 'POST',
        url: '/lancamentos',
        headers: c.h,
        payload: {
          direcao: 'RECEIVABLE',
          descricao,
          valor: '10.00',
          vencimento,
          formaDePagamento: 'CASH',
          pessoaId: c.tia.id,
        },
      });
      expect(criada.statusCode).toBe(201);
    }

    const lista = await app.inject({
      method: 'GET',
      url: '/lancamentos?direcao=RECEIVABLE&situacao=TODAS',
      headers: c.h,
    });
    const porDescricao = new Map(
      lista
        .json()
        .map((item: { descricao: string; atrasado: boolean }) => [item.descricao, item.atrasado]),
    );

    expect(porDescricao.get('Vence hoje')).toBe(false);
    expect(porDescricao.get('Venceu ontem')).toBe(true);
  });
});
