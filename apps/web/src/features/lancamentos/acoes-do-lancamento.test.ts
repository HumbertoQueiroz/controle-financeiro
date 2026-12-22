import { describe, expect, it } from 'vitest';
import {
  acoesDoLancamento,
  podeRemoverPagamento,
  quitavelNoFechamento,
} from './acoes-do-lancamento';

type Item = Parameters<typeof acoesDoLancamento>[0];

function item(dados: Partial<Item> = {}): Item {
  return {
    status: 'OPEN',
    origem: 'MANUAL',
    editavel: true,
    removivel: true,
    valorLiquidado: '0',
    somenteLeitura: false,
    podeDeclararPagamento: true,
    podePedirAlteracao: true,
    pagamentos: [{ podeRemover: true }],
    ...dados,
  };
}

const EDITOR = { podeEditar: true, podePedirAlteracao: false };
const COLABORADOR = { podeEditar: false, podePedirAlteracao: true };
const LEITOR = { podeEditar: false, podePedirAlteracao: false };

describe('acoesDoLancamento', () => {
  it('quem está no lançamento e edita vê tudo', () => {
    expect(acoesDoLancamento(item(), EDITOR)).toEqual({
      darBaixa: true,
      estornar: false,
      editar: true,
      pedirAlteracao: false,
      adiar: true,
      excluir: true,
      removerPagamento: true,
    });
  });

  it('baixado troca a baixa pelo estorno e tira adiar e excluir', () => {
    const acoes = acoesDoLancamento(item({ status: 'SETTLED' }), EDITOR);

    expect(acoes).toMatchObject({ darBaixa: false, estornar: true, adiar: false, excluir: false });
  });

  it('visto por liberação: nada se altera, e quem edita pode pedir alteração', () => {
    const acoes = acoesDoLancamento(
      item({
        somenteLeitura: true,
        podeDeclararPagamento: false,
        pagamentos: [{ podeRemover: false }],
      }),
      EDITOR,
    );

    expect(acoes).toEqual({
      darBaixa: false,
      estornar: false,
      editar: false,
      pedirAlteracao: true,
      adiar: false,
      excluir: false,
      removerPagamento: false,
    });
  });

  it('baixado e só leitura não oferece estorno', () => {
    const acoes = acoesDoLancamento(
      item({
        status: 'SETTLED',
        somenteLeitura: true,
        podeDeclararPagamento: false,
        pagamentos: [{ podeRemover: false }],
      }),
      EDITOR,
    );

    expect(acoes.estornar).toBe(false);
  });

  it('a dívida de outra casa: só a baixa declarada, sem pedido de alteração', () => {
    const acoes = acoesDoLancamento(
      item({
        somenteLeitura: true,
        podeDeclararPagamento: true,
        podePedirAlteracao: false,
        pagamentos: [],
      }),
      EDITOR,
    );

    expect(acoes).toEqual({
      darBaixa: true,
      estornar: false,
      editar: false,
      pedirAlteracao: false,
      adiar: false,
      excluir: false,
      removerPagamento: false,
    });
  });

  it('o colaborador pede alteração, também no que só vê', () => {
    expect(acoesDoLancamento(item(), COLABORADOR).pedirAlteracao).toBe(true);
    expect(
      acoesDoLancamento(item({ somenteLeitura: true, podeDeclararPagamento: false }), COLABORADOR)
        .pedirAlteracao,
    ).toBe(true);
    expect(acoesDoLancamento(item(), COLABORADOR)).toMatchObject({
      darBaixa: false,
      editar: false,
      excluir: false,
      removerPagamento: false,
    });
  });

  it('o que não é editável (fatura, rateio) não se edita nem se pede', () => {
    const fatura = item({ origem: 'INVOICE', editavel: false, removivel: false });

    expect(acoesDoLancamento(fatura, EDITOR)).toMatchObject({
      editar: false,
      adiar: false,
      excluir: false,
    });
    expect(acoesDoLancamento(fatura, COLABORADOR).pedirAlteracao).toBe(false);
  });

  it('sem quem decida (podePedirAlteracao falso), ninguém pede alteração', () => {
    const semDecisor = item({ podePedirAlteracao: false });

    expect(acoesDoLancamento(semDecisor, COLABORADOR).pedirAlteracao).toBe(false);
    expect(acoesDoLancamento({ ...semDecisor, somenteLeitura: true }, EDITOR).pedirAlteracao).toBe(
      false,
    );
  });

  it('quem declarou de fora da casa remove a própria declaração pendente', () => {
    const acoes = acoesDoLancamento(
      item({
        somenteLeitura: true,
        podeDeclararPagamento: true,
        podePedirAlteracao: false,
        pagamentos: [{ podeRemover: true }],
      }),
      EDITOR,
    );

    expect(acoes.removerPagamento).toBe(true);
    expect(podeRemoverPagamento({ podeRemover: true }, EDITOR)).toBe(true);
    expect(podeRemoverPagamento({ podeRemover: true }, COLABORADOR)).toBe(false);
  });

  it('estornar só aparece quando todos os pagamentos podem sair', () => {
    const confirmadoPeloCredor = item({
      status: 'SETTLED',
      pagamentos: [{ podeRemover: true }, { podeRemover: false }],
    });

    expect(acoesDoLancamento(confirmadoPeloCredor, EDITOR).estornar).toBe(false);
    expect(acoesDoLancamento(item({ status: 'SETTLED', pagamentos: [] }), EDITOR).estornar).toBe(
      true,
    );
  });

  it('o leitor não tem ação nenhuma', () => {
    expect(Object.values(acoesDoLancamento(item(), LEITOR)).some(Boolean)).toBe(false);
  });
});

describe('quitavelNoFechamento', () => {
  it('lançamento de outra casa não entra na quitação', () => {
    expect(quitavelNoFechamento({ somenteLeitura: true })).toBe(false);
    expect(quitavelNoFechamento({ somenteLeitura: false })).toBe(true);
  });

  it('o que já foi declarado e aguarda confirmação não entra (EXP-025)', () => {
    expect(quitavelNoFechamento({ somenteLeitura: false, aguardandoConfirmacao: true })).toBe(
      false,
    );
    expect(quitavelNoFechamento({ somenteLeitura: false, aguardandoConfirmacao: false })).toBe(
      true,
    );
  });
});
