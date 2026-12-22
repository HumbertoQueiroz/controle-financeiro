import type { Lancamento, Pagamento } from '@controle/shared';

type CamposDasAcoes = Pick<
  Lancamento,
  | 'status'
  | 'origem'
  | 'editavel'
  | 'removivel'
  | 'valorLiquidado'
  | 'somenteLeitura'
  | 'podeDeclararPagamento'
  | 'podePedirAlteracao'
> & { pagamentos: Pick<Pagamento, 'podeRemover'>[] };

/** O que o papel na casa ativa permite, como `usePapel` devolve. */
export interface PapelNaCasa {
  podeEditar: boolean;
  podePedirAlteracao: boolean;
}

export interface AcoesDoLancamento {
  darBaixa: boolean;
  estornar: boolean;
  editar: boolean;
  pedirAlteracao: boolean;
  adiar: boolean;
  excluir: boolean;
  /**
   * Remover **algum** pagamento do histórico (inclui o "Não recebi" de quem recebe). Qual
   * deles, cada pagamento diz por `podeRemover` — veja {@link podeRemoverPagamento}.
   */
  removerPagamento: boolean;
}

/**
 * Os botões que a lista mostra para um lançamento.
 *
 * Duas regras se cruzam aqui. O **papel** na casa diz se a pessoa altera alguma coisa
 * (leitor não, colaborador só pede). O `somenteLeitura` do próprio lançamento diz se ela
 * altera **este**: visão é só visão — quem o vê pela liberação de outro membro, ou por ser de
 * outra casa, lê e não mexe, e a API recusa com 404. Esconder o botão é conveniência; a
 * recusa da rota é o que vale.
 *
 * A exceção é a baixa: quem deve, vendo de fora da casa, ainda declara que pagou
 * (`podeDeclararPagamento`), e o pagamento espera a confirmação de quem recebe. Quem declarou
 * desfaz a própria declaração enquanto ela está pendente; depois de confirmada, só quem
 * recebe estorna. É o `podeRemover` de cada pagamento que diz isso.
 */
export function acoesDoLancamento(item: CamposDasAcoes, papel: PapelNaCasa): AcoesDoLancamento {
  const baixado = item.status === 'SETTLED';
  const escreve = papel.podeEditar && !item.somenteLeitura;

  const removiveis = item.pagamentos.filter((pagamento) => pagamento.podeRemover).length;

  return {
    darBaixa: papel.podeEditar && !baixado && item.podeDeclararPagamento,
    // Estornar apaga todos os pagamentos, então só aparece quando cada um deles pode sair.
    // Um pagamento já confirmado, para quem deve, só quem recebe estorna (a API dá 422).
    estornar:
      papel.podeEditar &&
      baixado &&
      (item.pagamentos.length > 0 ? removiveis === item.pagamentos.length : !item.somenteLeitura),
    // Editar exige `editavel`: o que vem de fatura, rateio ou repasse se corrige na origem.
    editar: escreve && item.editavel,
    // O colaborador pede sempre que editaria; quem edita pede quando só vê o lançamento.
    // `podePedirAlteracao` vem da API: falso quando ninguém da casa ativa estaria lá para
    // decidir (a dívida lançada na casa de outra pessoa, ou um lançamento só meu).
    pedirAlteracao:
      item.editavel &&
      item.podePedirAlteracao &&
      (papel.podePedirAlteracao || (papel.podeEditar && item.somenteLeitura)),
    // Adiar não cabe onde a data já é fato (baixa) nem onde pertence a outro documento.
    adiar: escreve && !baixado && item.origem !== 'INVOICE',
    excluir: escreve && item.removivel && !baixado && item.valorLiquidado === '0',
    removerPagamento: papel.podeEditar && removiveis > 0,
  };
}

/** Se o botão de remover aparece neste pagamento: o papel altera, e a API diz que pode. */
export function podeRemoverPagamento(
  pagamento: Pick<Pagamento, 'podeRemover'>,
  papel: PapelNaCasa,
): boolean {
  return papel.podeEditar && pagamento.podeRemover;
}

/**
 * Se o lançamento entra na quitação em lote do fechamento.
 *
 * Fica de fora:
 * - o de outra casa (`somenteLeitura`, a dívida que o amigo lançou na casa dele): quitá-lo
 *   seria escrever numa casa da qual não participo, e a API recusa a seleção inteira;
 * - o que **aguarda confirmação** (EXP-025): quem deve já declarou o valor todo, e só falta
 *   quem recebe confirmar. Quitar de novo gravaria o pagamento em dobro, e a API recusa.
 */
export function quitavelNoFechamento(
  item: Pick<Lancamento, 'somenteLeitura'> & { aguardandoConfirmacao?: boolean },
): boolean {
  return !item.somenteLeitura && !item.aguardandoConfirmacao;
}
