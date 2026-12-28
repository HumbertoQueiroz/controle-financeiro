import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ArrowCounterClockwise,
  CalendarPlus,
  Check,
  Eye,
  PencilSimple,
  Receipt,
  Tag,
  UserMinus,
  Trash,
} from '@phosphor-icons/react';
import { useState, type FormEvent } from 'react';
import type { Lancamento, ResumoDeContas } from '@controle/shared';
import { deCentavos, formatarValor, paraCentavos } from '@controle/shared';
import { api, ApiError } from '@/lib/api';
import { useEnvioUnico } from '@/lib/erros';
import { paraValorCanonico } from '@/lib/valor';
import { cn, deslocarMes, formatarData, formatarMes, hoje } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Campo, Input, Select } from '@/components/ui/campo';
import { Cartao } from '@/components/ui/cartao';
import { Painel } from '@/components/ui/painel';
import { PainelDeConfirmacao } from '@/components/ui/painel-de-confirmacao';
import { Valor } from '@/components/ui/valor';
import {
  CLASSE_DA_AREA_DE_TEXTO,
  PainelDeLancamento,
} from '@/features/lancamentos/painel-de-lancamento';
import {
  acoesDoLancamento,
  podeRemoverPagamento,
} from '@/features/lancamentos/acoes-do-lancamento';
import { usePapel } from '@/features/espaco/use-espaco';
import { textoDoVencimento } from './vencimento';
import { SeletorDeCategoria } from '@/features/categorias/seletor-de-categoria';
import { useLancamentosComPedidoPendente } from '@/features/espaco/use-solicitacoes';

const ROTULO_DA_ORIGEM: Record<Lancamento['origem'], string> = {
  INVOICE: 'Fatura',
  CARD_ENTRY: 'Repasse',
  GROUP_EXPENSE: 'Rateio',
  RECURRENCE: 'Recorrente',
  MANUAL: 'Avulso',
};

type Pagamento = Lancamento['pagamentos'][number];

/**
 * A mensagem de uma mutação que falhou, para o painel de confirmação mostrar.
 *
 * O painel precisa de `string | null`, e não do objeto de erro: enquanto não houve falha o
 * lugar do aviso fica vazio, e não com um "undefined" qualquer ocupando espaço.
 */
function erroDa(mutacao: { isError: boolean; error: unknown }, padrao: string) {
  if (!mutacao.isError) return null;

  return mutacao.error instanceof Error ? mutacao.error.message : padrao;
}

export function ListaDeLancamentos({
  itens,
  classificavel = false,
}: {
  itens: Lancamento[];
  /**
   * Mostra o botão de categoria em cada lançamento que é seu. Ligado onde a categoria é o
   * que se veio fazer — as compras no cartão de outro membro, que não têm outra tela de
   * classificação além desta.
   */
  classificavel?: boolean;
}) {
  const clienteDeQuery = useQueryClient();
  // Leitor e colaborador veem a lista igual, mas sem os botões que a API recusaria; o
  // colaborador ganha o "Pedir alteração" no lugar do "Editar". O lançamento só de leitura
  // (visão liberada, ou de outra casa) perde os botões de alteração para qualquer papel.
  const papel = usePapel();
  const comPedido = useLancamentosComPedidoPendente();
  const [baixando, setBaixando] = useState<Lancamento | null>(null);
  const [detalhando, setDetalhando] = useState<string | null>(null);
  const [editando, setEditando] = useState<{ lancamento: Lancamento; pedido: boolean } | null>(
    null,
  );
  const [adiando, setAdiando] = useState<Lancamento | null>(null);
  const [classificando, setClassificando] = useState<Lancamento | null>(null);
  const [contestando, setContestando] = useState<Lancamento | null>(null);
  const [motivo, setMotivo] = useState('');
  const [estornando, setEstornando] = useState<Lancamento | null>(null);
  const [excluindo, setExcluindo] = useState<Lancamento | null>(null);
  const [removendoPagamento, setRemovendoPagamento] = useState<{
    lancamento: Lancamento;
    pagamento: Pagamento;
  } | null>(null);

  // O painel lê da lista, e não de uma cópia guardada no estado: confirmar um pagamento
  // atualiza a lista, e uma cópia congelada continuaria mostrando "pendente" depois disso.
  const detalhado = itens.find((item) => item.id === detalhando) ?? null;

  // Uma trava por ação: o `disabled` do botão chega um render atrasado, e o clique duplo
  // mandava duas chamadas (INI-001, rodada 4).
  const excluirUmaVez = useEnvioUnico();
  const estornarUmaVez = useEnvioUnico();
  const removerUmaVez = useEnvioUnico();

  const invalidar = () =>
    Promise.all([
      clienteDeQuery.invalidateQueries({ queryKey: ['lancamentos'] }),
      clienteDeQuery.invalidateQueries({ queryKey: ['orcamento'] }),
      clienteDeQuery.invalidateQueries({ queryKey: ['resumo'] }),
      clienteDeQuery.invalidateQueries({ queryKey: ['contas'] }),
      clienteDeQuery.invalidateQueries({ queryKey: ['avisos'] }),
    ]);

  const classificar = useMutation({
    mutationFn: ({ id, categoriaId }: { id: string; categoriaId: string | null }) =>
      api.post('/classificar', { lancamentosIds: [id], categoriaId }),
    onSuccess: async () => {
      setClassificando(null);
      await invalidar();
    },
  });

  const contestar = useMutation({
    mutationFn: ({ id, mensagem }: { id: string; mensagem: string }) =>
      api.post('/solicitacoes/contestar', {
        lancamentoId: id,
        ...(mensagem.trim() && { mensagem: mensagem.trim() }),
      }),
    onSuccess: async () => {
      setContestando(null);
      await Promise.all([
        invalidar(),
        clienteDeQuery.invalidateQueries({ queryKey: ['solicitacoes'] }),
      ]);
    },
  });

  const estornar = useMutation({
    mutationFn: (id: string) => api.delete(`/lancamentos/${id}/baixa`),
    onSuccess: async () => {
      await invalidar();
      setEstornando(null);
    },
  });

  const excluir = useMutation({
    mutationFn: (id: string) => api.delete(`/lancamentos/${id}`),
    onSuccess: async () => {
      await invalidar();
      setExcluindo(null);
    },
  });

  /**
   * Remover um pagamento vive aqui, e não dentro do painel de histórico, porque a
   * confirmação **substitui** aquele painel em vez de abrir por cima dele — e quem sabe
   * reabrir o histórico depois do cancelamento é quem controla `detalhando`.
   */
  const removerPagamento = useMutation({
    mutationFn: ({ lancamentoId, pagamentoId }: { lancamentoId: string; pagamentoId: string }) =>
      api.delete(`/lancamentos/${lancamentoId}/pagamentos/${pagamentoId}`),
    onSuccess: async () => {
      await invalidar();
      setRemovendoPagamento(null);
    },
  });

  return (
    <>
      <ul className="flex flex-col gap-2">
        {itens.map((item) => {
          const baixado = item.status === 'SETTLED';
          const pendentes = item.pagamentos.filter((pagamento) => !pagamento.confirmado).length;
          const acoes = acoesDoLancamento(item, papel);
          // Remover pagamento mora no painel de pagamentos, que já conta pelo histórico.
          const { removerPagamento: _, ...daLinha } = acoes;
          const podeClassificar = classificavel && papel.podeEditar && !item.somenteLeitura;
          // Com a contestação já aberta, o botão sumiria de qualquer jeito com o 409.
          const podeContestar =
            item.podeContestar &&
            (papel.podeEditar || papel.podePedirAlteracao) &&
            !comPedido.has(item.id);
          const temBotao =
            Object.values(daLinha).some(Boolean) ||
            item.pagamentos.length > 0 ||
            podeClassificar ||
            podeContestar;

          return (
            <li key={item.id}>
              <Cartao className="flex flex-col gap-3 p-4">
                <div className="flex items-start justify-between gap-3">
                  <div className="flex min-w-0 flex-col gap-0.5">
                    <p className="truncate font-medium text-texto">{item.descricao}</p>

                    <p className="flex items-center gap-1.5 text-xs text-texto-suave">
                      {/* O ponto colorido antes do nome: a cor sozinha não identifica a
                          categoria para quem não distingue matizes, o nome sim. */}
                      {item.categoria && (
                        <span
                          aria-hidden
                          className="size-2 shrink-0 rounded-full"
                          style={{ backgroundColor: item.categoriaCor ?? 'var(--cor-texto-suave)' }}
                        />
                      )}
                      <span className="truncate">
                        {item.categoria ? `${item.categoria} · ` : ''}
                        {item.contraparte ? `${item.contraparte} · ` : ''}
                        {ROTULO_DA_ORIGEM[item.origem]}
                      </span>
                    </p>

                    {/* As duas datas juntas: o que foi combinado e o que aconteceu. */}
                    <p className="text-xs text-texto-suave">
                      {/* Compra de cartão leva a data em que foi feita: só o vencimento não
                          responde "que gasto foi esse", que é o que se confere no extrato. */}
                      {item.origem === 'CARD_ENTRY' &&
                        `Compra em ${formatarData(item.dataDoLancamento)} · `}
                      Vence {textoDoVencimento(item)}
                      {item.dataDaBaixa && ` · baixado em ${formatarData(item.dataDaBaixa)}`}
                    </p>

                    {/* De onde o título veio, quando não nasceu neste mês.
                        Sem a marca, quem abre o mês encontra uma conta que não esperava e
                        não tem como saber que ela foi empurrada de propósito. */}
                    {item.adiadoDe && (
                      <p className="text-xs text-texto-suave">
                        Adiado de {formatarMes(item.adiadoDe)}
                        {item.vezesAdiado > 1 && ` · ${item.vezesAdiado}ª vez`}
                      </p>
                    )}

                    {/* A observação aparece na lista, e não só na edição: ela existe para
                        ser relida meses depois, e escondê-la atrás de um clique é o mesmo
                        que não a ter. */}
                    {item.observacao && (
                      // `wrap-anywhere`: texto livre de até 500 caracteres pode vir sem um
                      // espaço sequer, e sem quebra ele empurra a tela inteira para o lado.
                      <p className="whitespace-pre-line text-xs italic text-texto-suave wrap-anywhere">
                        {item.observacao}
                      </p>
                    )}
                  </div>

                  <div className="flex shrink-0 flex-col items-end gap-1">
                    <Valor valor={item.restante === '0.00' ? item.valor : item.restante} />

                    {/* A divisão da fatura, embaixo do valor cheio — nunca no lugar dele.

                        A linha da fatura é onde fica o botão de dar baixa, e o número do
                        topo tem de continuar sendo o que o banco cobra. Trocá-lo pela sua
                        parte faria a tela prometer R$ 1.211 ao lado de um botão que
                        registra o pagamento de R$ 4.079.

                        Todos os participantes aparecem, você inclusive: sem a sua linha,
                        descobrir quanto sobra para você exigia subtrair de cabeça. */}
                    {item.partesDaFatura.map((parte) => (
                      <span
                        key={parte.pessoaId ?? 'eu'}
                        className="flex items-center gap-1.5 text-xs tabular-nums text-texto-suave"
                      >
                        {parte.cor && (
                          <span
                            aria-hidden
                            className="size-2 shrink-0 rounded-full"
                            style={{ backgroundColor: parte.cor }}
                          />
                        )}
                        <span className={cn(parte.sua && 'font-medium text-texto')}>
                          {parte.nome}
                        </span>
                        <span className={cn(parte.sua && 'font-medium text-texto')}>
                          {formatarValor(parte.valor)}
                        </span>
                      </span>
                    ))}

                    {item.valorPrevisto && !item.previstoNoValor && (
                      <span className="text-xs tabular-nums text-texto-suave">
                        + {formatarValor(item.valorPrevisto)} previsto
                      </span>
                    )}

                    {baixado && (
                      <span className="rounded-full bg-positivo-suave px-2 py-0.5 text-xs text-positivo">
                        Baixado
                      </span>
                    )}

                    {/* Atrasado leva rótulo além da cor: só vermelho não se lê. */}
                    {item.atrasado && (
                      <span className="rounded-full bg-negativo-suave px-2 py-0.5 text-xs text-negativo">
                        Atrasado
                      </span>
                    )}

                    {item.status === 'PARTIAL' && (
                      <span className="rounded-full bg-superficie-2 px-2 py-0.5 text-xs text-texto-suave">
                        Parcial
                      </span>
                    )}

                    {/* A etiqueta mais importante do cartão quando existe: é o único aviso
                        de que alguém disse ter pagado e ninguém confirmou ainda. */}
                    {comPedido.has(item.id) && (
                      <span className="rounded-full bg-atencao-suave px-2 py-0.5 text-xs text-atencao">
                        {comPedido.get(item.id)?.contestacao ? 'Contestada' : 'Alteração pendente'}
                      </span>
                    )}

                    {pendentes > 0 && (
                      <span className="rounded-full bg-atencao-suave px-2 py-0.5 text-xs text-atencao">
                        {item.podeConfirmarPagamentos
                          ? `${pendentes} a confirmar`
                          : 'Aguardando confirmação'}
                      </span>
                    )}

                    {/* Neutro de propósito: não é alerta, é o motivo de faltarem botões. O
                        texto diz o que a ausência deles sozinha não diria. */}
                    {item.somenteLeitura && (
                      <span className="flex items-center gap-1 rounded-full bg-superficie-2 px-2 py-0.5 text-xs text-texto-suave">
                        <Eye size={12} aria-hidden />
                        Só leitura
                      </span>
                    )}
                  </div>
                </div>

                {temBotao && (
                  <div className="flex flex-wrap items-center gap-2 border-t border-borda pt-3">
                    {acoes.estornar && (
                      <Button
                        variante="secundaria"
                        tamanho="pequeno"
                        onClick={() => {
                          estornar.reset();
                          setEstornando(item);
                        }}
                      >
                        <ArrowCounterClockwise size={16} aria-hidden />
                        Estornar baixa
                      </Button>
                    )}

                    {podeClassificar && (
                      <Button
                        variante="secundaria"
                        tamanho="pequeno"
                        onClick={() => {
                          classificar.reset();
                          setClassificando(item);
                        }}
                      >
                        <Tag size={16} aria-hidden />
                        {item.categoria ? 'Categoria' : 'Classificar'}
                      </Button>
                    )}

                    {podeContestar && (
                      <Button
                        variante="secundaria"
                        tamanho="pequeno"
                        onClick={() => {
                          contestar.reset();
                          setMotivo('');
                          setContestando(item);
                        }}
                      >
                        <UserMinus size={16} aria-hidden />
                        Não fui eu
                      </Button>
                    )}

                    {acoes.darBaixa && (
                      <Button tamanho="pequeno" onClick={() => setBaixando(item)}>
                        <Check size={16} aria-hidden />
                        Dar baixa
                      </Button>
                    )}

                    {item.pagamentos.length > 0 && (
                      <Button
                        variante="secundaria"
                        tamanho="pequeno"
                        onClick={() => setDetalhando(item.id)}
                      >
                        <Receipt size={16} aria-hidden />
                        Pagamentos ({item.pagamentos.length})
                      </Button>
                    )}

                    {/* Editar exige só `editavel` — o que vem de fatura, rateio ou recorrência
                      se corrige na origem. Diferente de excluir, editar segue valendo com
                      pagamento registrado: a descrição e a observação continuam corrigíveis,
                      e é o painel que tranca o valor. */}
                    {(acoes.editar || acoes.pedirAlteracao) && (
                      <Button
                        variante="secundaria"
                        tamanho="pequeno"
                        onClick={() => setEditando({ lancamento: item, pedido: !acoes.editar })}
                      >
                        <PencilSimple size={16} aria-hidden />
                        {acoes.editar ? 'Editar' : 'Pedir alteração'}
                      </Button>
                    )}

                    {/* Adiar move o vencimento, e por isso não cabe onde a data já é fato
                      consumado (baixa) nem onde ela pertence a outro documento (fatura). */}
                    {acoes.adiar && (
                      <Button
                        variante="secundaria"
                        tamanho="pequeno"
                        onClick={() => setAdiando(item)}
                      >
                        <CalendarPlus size={16} aria-hidden />
                        {item.direcao === 'PAYABLE' ? 'Adiar' : 'Pular'}
                      </Button>
                    )}

                    {/* `removivel`, e não `editavel`: a fatura só de projeções não se edita
                      aqui — o valor vem das linhas — mas pode ser apagada, porque é
                      planejamento e não dívida. */}
                    {acoes.excluir && (
                      <Button
                        variante="fantasma"
                        tamanho="pequeno"
                        onClick={() => {
                          excluir.reset();
                          setExcluindo(item);
                        }}
                      >
                        <Trash size={16} aria-hidden />
                        Excluir
                      </Button>
                    )}
                  </div>
                )}
              </Cartao>
            </li>
          );
        })}
      </ul>

      <PainelDeBaixa
        lancamento={baixando}
        aoFechar={() => setBaixando(null)}
        aoConcluir={invalidar}
      />

      <PainelDePagamentos
        lancamento={detalhado}
        aoFechar={() => setDetalhando(null)}
        aoConcluir={invalidar}
        aoPedirRemocao={(lancamento, pagamento) => {
          removerPagamento.reset();
          // Fecha o histórico antes de confirmar: um painel sobre o outro dividiria o Escape
          // entre os dois e devolveria a rolagem do fundo ao fechar só o de cima.
          setDetalhando(null);
          setRemovendoPagamento({ lancamento, pagamento });
        }}
      />

      <Painel
        aberto={contestando !== null}
        aoFechar={() => setContestando(null)}
        titulo="Não fui eu"
        descricao={
          contestando ? `${contestando.descricao} · ${formatarValor(contestando.valor)}` : undefined
        }
        rodape={
          <div className="flex gap-2">
            <Button variante="secundaria" largura="cheia" onClick={() => setContestando(null)}>
              Cancelar
            </Button>
            <Button
              largura="cheia"
              disabled={contestar.isPending}
              onClick={() =>
                contestando && contestar.mutate({ id: contestando.id, mensagem: motivo })
              }
            >
              {contestar.isPending ? 'Enviando…' : 'Enviar'}
            </Button>
          </div>
        }
      >
        <div className="flex flex-col gap-4">
          <p className="text-sm text-texto-suave">
            {contestando?.contraparte ?? 'O titular do cartão'} recebe o pedido e decide. Se
            aceitar, a compra sai da sua conta e volta para a fatura dele.
          </p>
          <Campo rotulo="Comentário (opcional)">
            {(id) => (
              <textarea
                id={id}
                rows={3}
                maxLength={500}
                value={motivo}
                onChange={(evento) => setMotivo(evento.target.value)}
                placeholder="Não reconheço esta compra"
                className={CLASSE_DA_AREA_DE_TEXTO}
              />
            )}
          </Campo>
          {contestar.isError && (
            <p role="alert" className="text-sm text-negativo">
              {contestar.error instanceof Error
                ? contestar.error.message
                : 'Não foi possível enviar.'}
            </p>
          )}
        </div>
      </Painel>

      <Painel
        aberto={classificando !== null}
        aoFechar={() => setClassificando(null)}
        titulo="Categoria do lançamento"
        descricao={classificando?.descricao}
      >
        <SeletorDeCategoria
          rotulo="Categoria"
          valor={classificando?.categoriaId ?? null}
          aoMudar={(categoriaId) =>
            classificando && classificar.mutate({ id: classificando.id, categoriaId })
          }
        />
        {classificar.isError && (
          <p role="alert" className="text-sm text-negativo">
            Não foi possível salvar a categoria.
          </p>
        )}
      </Painel>

      {/* Montado só com o título em mão, e com `key` nele: os campos do formulário são não
          controlados, então é a montagem que carrega os valores — sem a chave, abrir o
          segundo título mostraria os dados do primeiro. */}
      {editando && (
        <PainelDeLancamento
          key={editando.lancamento.id}
          aberto
          aoFechar={() => setEditando(null)}
          direcao={editando.lancamento.direcao}
          lancamento={editando.lancamento}
          pedido={editando.pedido}
        />
      )}

      <PainelDeAdiamento
        lancamento={adiando}
        aoFechar={() => setAdiando(null)}
        aoConcluir={invalidar}
      />

      <PainelDeConfirmacao
        aberto={excluindo !== null}
        aoFechar={() => setExcluindo(null)}
        titulo="Excluir lançamento"
        /* A conta de recorrência sai só deste mês. Dizer o contrário assustaria quem tem
           medo de perder o molde inteiro — que é o que "não dá para desfazer" sugere. */
        descricao={
          excluindo?.origem === 'RECURRENCE'
            ? 'A conta sai deste mês e não é gerada de novo nele. A recorrência continua: os próximos meses seguem nascendo normalmente.'
            : excluindo?.origem === 'INVOICE'
              ? 'Esta fatura não tem nada vindo do extrato: é só planejamento. Ela e as projeções deste mês são apagadas, e o cartão volta a projetar no mês seguinte.'
              : 'O lançamento sai da lista e do orçamento do mês. Não dá para desfazer: para tê-lo de volta é preciso lançar tudo de novo.'
        }
        rotuloDeConfirmar="Excluir lançamento"
        emAndamento={excluir.isPending}
        erro={erroDa(excluir, 'Não foi possível excluir')}
        aoConfirmar={() => excluirUmaVez(() => excluir.mutateAsync(excluindo!.id))}
      >
        <p className="text-sm text-texto wrap-anywhere">
          <strong>{excluindo?.descricao}</strong> — {formatarValor(excluindo?.valor ?? '0')}
        </p>
      </PainelDeConfirmacao>

      <PainelDeConfirmacao
        aberto={estornando !== null}
        aoFechar={() => setEstornando(null)}
        titulo="Estornar baixa"
        descricao="Todos os pagamentos deste título são apagados, inclusive os que ainda aguardavam confirmação, e ele volta a aparecer como previsto."
        rotuloDeConfirmar="Estornar baixa"
        rotuloEmAndamento="Estornando…"
        emAndamento={estornar.isPending}
        erro={erroDa(estornar, 'Não foi possível estornar')}
        aoConfirmar={() => estornarUmaVez(() => estornar.mutateAsync(estornando!.id))}
      >
        <p className="text-sm text-texto wrap-anywhere">
          <strong>{estornando?.descricao}</strong> — {formatarValor(estornando?.valor ?? '0')}
          {estornando && estornando.pagamentos.length > 1
            ? ` · ${estornando.pagamentos.length} pagamentos`
            : ''}
        </p>

        {/* O caminho mais brando fica escrito aqui: quem só quer desfazer um pagamento
            errado não precisa apagar os outros junto. */}
        <p className="text-sm text-texto-suave">
          Para desfazer só um deles, abra Pagamentos e remova aquele pagamento.
        </p>
      </PainelDeConfirmacao>

      <PainelDeConfirmacao
        aberto={removendoPagamento !== null}
        // Cancelar devolve ao histórico de onde a pessoa veio, e não à lista: o painel foi
        // fechado só para dar lugar a esta pergunta.
        aoFechar={() => {
          setDetalhando(removendoPagamento?.lancamento.id ?? null);
          setRemovendoPagamento(null);
        }}
        titulo="Remover pagamento"
        descricao={
          removendoPagamento?.pagamento.confirmado
            ? 'Este pagamento é apagado e o valor volta a faltar no título. Os outros pagamentos ficam como estão.'
            : 'Este pagamento é apagado. Ele ainda não tinha sido confirmado, então o que falta no título não muda — some o anúncio de que o dinheiro foi enviado.'
        }
        rotuloDeConfirmar="Remover pagamento"
        rotuloEmAndamento="Removendo…"
        emAndamento={removerPagamento.isPending}
        erro={erroDa(removerPagamento, 'Não foi possível remover')}
        aoConfirmar={() =>
          removerUmaVez(() =>
            removerPagamento.mutateAsync({
              lancamentoId: removendoPagamento!.lancamento.id,
              pagamentoId: removendoPagamento!.pagamento.id,
            }),
          )
        }
      >
        {removendoPagamento && (
          <p className="text-sm text-texto wrap-anywhere">
            {formatarData(removendoPagamento.pagamento.pagoEm)} —{' '}
            {formatarValor(removendoPagamento.pagamento.valor)} em{' '}
            <strong>{removendoPagamento.lancamento.descricao}</strong>
          </p>
        )}
      </PainelDeConfirmacao>
    </>
  );
}

/**
 * Adiar (a pagar) ou pular (a receber): a mesma ação vista dos dois lados.
 *
 * Confirmação com o mês de destino escrito, porque a ação some da tela atual — o título sai
 * do mês que está aberto e reaparece no seguinte. Sem dizer para onde foi, parece que
 * desapareceu.
 */
function PainelDeAdiamento({
  lancamento,
  aoFechar,
  aoConcluir,
}: {
  lancamento: Lancamento | null;
  aoFechar: () => void;
  aoConcluir: () => Promise<unknown>;
}) {
  const [motivo, setMotivo] = useState('');
  const [erro, setErro] = useState<string | null>(null);
  const adiarUmaVez = useEnvioUnico();

  const aPagar = lancamento?.direcao === 'PAYABLE';
  // A API já assume o mês seguinte quando `para` não vai; aqui o cálculo é só para dizer
  // à pessoa qual mês é esse antes de ela confirmar.
  const destino = lancamento ? deslocarMes(String(lancamento.vencimento).slice(0, 7), 1) : '';

  const adiar = useMutation({
    mutationFn: () =>
      api.post(
        `/lancamentos/${lancamento!.id}/adiar`,
        motivo.trim() ? { motivo: motivo.trim() } : {},
      ),
    onSuccess: async () => {
      setErro(null);
      setMotivo('');
      await aoConcluir();
      aoFechar();
    },
    onError: (falha) => setErro(falha instanceof Error ? falha.message : 'Não foi possível adiar'),
  });

  return (
    <Painel
      aberto={Boolean(lancamento)}
      aoFechar={aoFechar}
      titulo={aPagar ? 'Adiar para o próximo mês?' : 'Pular para o próximo mês?'}
      descricao={
        lancamento
          ? `${lancamento.descricao} — ${formatarValor(lancamento.valor)} passa a vencer em ${formatarMes(destino)}, no mesmo dia. O título é o mesmo, e sai do mês atual.`
          : undefined
      }
      rodape={
        <>
          <Button variante="secundaria" onClick={aoFechar}>
            Cancelar
          </Button>
          <Button onClick={() => adiarUmaVez(() => adiar.mutateAsync())} disabled={adiar.isPending}>
            {adiar.isPending
              ? 'Movendo…'
              : aPagar
                ? 'Adiar para ' + formatarMes(destino)
                : 'Pular para ' + formatarMes(destino)}
          </Button>
        </>
      }
    >
      <Campo
        rotulo="Motivo (opcional)"
        auxilio={
          aPagar
            ? 'Vira observação do título. Em dezembro ninguém lembra por que a conta andou.'
            : 'Vira observação do título — o combinado com quem vai pagar.'
        }
      >
        {(id) => (
          <Input
            id={id}
            value={motivo}
            onChange={(evento) => setMotivo(evento.target.value)}
            maxLength={200}
            placeholder={aPagar ? 'Sem saldo este mês' : 'Ele paga junto com a de outubro'}
          />
        )}
      </Campo>

      {erro && (
        <p role="alert" className="pt-3 text-sm text-negativo">
          {erro}
        </p>
      )}
    </Painel>
  );
}

/**
 * O histórico de pagamentos do título, com a confirmação de quem recebe.
 *
 * Um pagamento pendente aparece para os **dois** lados: quem declarou precisa ver que o
 * anúncio foi registrado, e quem recebe precisa ver que há algo esperando por ele. Mostrar
 * só para um lado faria um dos dois achar que nada aconteceu.
 */
function PainelDePagamentos({
  lancamento,
  aoFechar,
  aoConcluir,
  aoPedirRemocao,
}: {
  lancamento: Lancamento | null;
  aoFechar: () => void;
  aoConcluir: () => Promise<unknown>;
  /** Remover é destrutivo e passa por confirmação — que quem monta este painel apresenta. */
  aoPedirRemocao: (lancamento: Lancamento, pagamento: Pagamento) => void;
}) {
  const [erro, setErro] = useState<string | null>(null);
  const papel = usePapel();
  const confirmarUmaVez = useEnvioUnico();

  const confirmar = useMutation({
    mutationFn: (pagamentoId: string) =>
      api.post(`/lancamentos/${lancamento!.id}/pagamentos/${pagamentoId}/confirmar`, {}),
    onSuccess: async () => {
      setErro(null);
      await aoConcluir();
    },
    onError: (falha) => setErro(falha instanceof Error ? falha.message : 'Não foi possível'),
  });

  return (
    <Painel
      aberto={Boolean(lancamento)}
      aoFechar={aoFechar}
      titulo="Pagamentos"
      descricao={
        lancamento
          ? `${lancamento.descricao} — falta ${formatarValor(lancamento.restante)}`
          : undefined
      }
    >
      <ul className="flex flex-col gap-2">
        {lancamento?.pagamentos.map((pagamento) => {
          // Cada pagamento diz se sai: quem recebe remove qualquer um; quem declarou (até de
          // fora da casa) remove a própria declaração enquanto está pendente.
          const podeRemover = podeRemoverPagamento(pagamento, papel);

          return (
            <li
              key={pagamento.id}
              className="flex flex-col gap-2 rounded-padrao border border-borda p-3"
            >
              <div className="flex items-start justify-between gap-3">
                <div className="flex min-w-0 flex-col gap-0.5">
                  <p className="text-sm text-texto">{formatarData(pagamento.pagoEm)}</p>
                  {pagamento.observacao && (
                    <p className="text-xs text-texto-suave wrap-anywhere">{pagamento.observacao}</p>
                  )}
                </div>

                <div className="flex shrink-0 flex-col items-end gap-1">
                  <Valor valor={pagamento.valor} />

                  {pagamento.confirmado ? (
                    <span className="rounded-full bg-positivo-suave px-2 py-0.5 text-xs text-positivo">
                      Confirmado
                    </span>
                  ) : (
                    <span className="rounded-full bg-atencao-suave px-2 py-0.5 text-xs text-atencao">
                      Pendente de confirmação
                    </span>
                  )}
                </div>
              </div>

              {!pagamento.confirmado && (
                <p className="text-xs text-texto-suave">
                  {lancamento.podeConfirmarPagamentos
                    ? 'Só entra no seu saldo depois que você confirmar que recebeu.'
                    : 'Só abate a dívida depois que quem recebe confirmar.'}
                </p>
              )}

              {(podeRemover || (lancamento.podeConfirmarPagamentos && !pagamento.confirmado)) && (
                <div className="flex flex-wrap items-center gap-2">
                  {/* O botão só aparece para quem recebe. A recusa da rota é o que vale;
                    esconder o botão é conveniência, não autorização. */}
                  {lancamento.podeConfirmarPagamentos && !pagamento.confirmado && (
                    <Button
                      tamanho="pequeno"
                      onClick={() => confirmarUmaVez(() => confirmar.mutateAsync(pagamento.id))}
                      disabled={confirmar.isPending}
                    >
                      <Check size={16} aria-hidden />
                      Confirmar pagamento
                    </Button>
                  )}

                  {podeRemover && (
                    <Button
                      variante="fantasma"
                      tamanho="pequeno"
                      onClick={() => aoPedirRemocao(lancamento, pagamento)}
                    >
                      <Trash size={16} aria-hidden />
                      {lancamento.podeConfirmarPagamentos && !pagamento.confirmado
                        ? 'Não recebi'
                        : 'Remover'}
                    </Button>
                  )}
                </div>
              )}
            </li>
          );
        })}
      </ul>

      {erro && (
        <p role="alert" className="pt-3 text-sm text-negativo">
          {erro}
        </p>
      )}
    </Painel>
  );
}

/**
 * Baixa: a segunda data do lançamento.
 *
 * A data é preenchida com hoje mas continua editável — quem registra no domingo o que
 * pagou na sexta precisa que o caixa mostre sexta, senão o fechamento erra na virada do mês.
 */
function PainelDeBaixa({
  lancamento,
  aoFechar,
  aoConcluir,
}: {
  lancamento: Lancamento | null;
  aoFechar: () => void;
  aoConcluir: () => Promise<unknown>;
}) {
  const [erro, setErro] = useState<string | null>(null);
  const [valorPago, setValorPago] = useState('');
  const [quitar, setQuitar] = useState(true);
  const enviarUmaVez = useEnvioUnico();

  const contas = useQuery({
    queryKey: ['contas'],
    queryFn: () => api.get<ResumoDeContas>('/contas'),
  });

  const restante = paraCentavos(lancamento?.restante ?? '0');
  // O campo guarda o texto como a pessoa escreve (`1.000,50`) até ela sair dele.
  const informado = valorPago ? paraCentavos(paraValorCanonico(valorPago) ?? '0') : restante;
  const diferenca = informado - restante;

  const darBaixa = useMutation({
    mutationFn: (dados: Record<string, unknown>) =>
      api.post(`/lancamentos/${lancamento!.id}/baixa`, dados),
    onSuccess: async () => {
      setErro(null);
      setValorPago('');
      setQuitar(true);
      await aoConcluir();
      aoFechar();
    },
    onError: async (falha) => {
      setErro(falha instanceof Error ? falha.message : 'Não foi possível');
      // 404 aqui é o título que sumiu enquanto o painel estava aberto — a despesa do rolê
      // foi excluída ao mesmo tempo. A frase da API fica, e a lista atrás é recarregada
      // para o título não continuar oferecendo uma baixa impossível.
      if (falha instanceof ApiError && falha.status === 404) await aoConcluir();
    },
  });

  const aoEnviar = (evento: FormEvent<HTMLFormElement>) => {
    evento.preventDefault();
    const dados = new FormData(evento.currentTarget);
    const contaId = String(dados.get('contaId') ?? '');

    const corpo = {
      dataDaBaixa: String(dados.get('dataDaBaixa')),
      ...(valorPago ? { valorPago: paraValorCanonico(valorPago) ?? valorPago } : {}),
      // Só faz diferença pagando a menor; a mais, o excedente é juros e o título quita de
      // qualquer jeito.
      quitar: diferenca < 0 ? quitar : false,
      ...(contaId ? { contaId } : {}),
    };

    // O clique duplo gravava o pagamento em dobro (INI-001, rodada 4).
    enviarUmaVez(() => darBaixa.mutateAsync(corpo));
  };

  return (
    <Painel
      aberto={Boolean(lancamento)}
      aoFechar={aoFechar}
      titulo="Dar baixa"
      descricao={
        lancamento
          ? `${lancamento.descricao} — falta ${formatarValor(lancamento.restante)}`
          : undefined
      }
    >
      <form onSubmit={aoEnviar} className="flex flex-col gap-4">
        {/* A baixa de quem só vê é uma declaração: o lançamento é de outra casa, e o que
            se registra aqui espera quem recebe confirmar. Dizer antes evita a surpresa de
            ver a dívida continuar aberta depois de "dar baixa". */}
        {lancamento?.somenteLeitura && (
          <p className="rounded-padrao border border-borda bg-superficie-2 p-3 text-sm text-texto-suave">
            Este lançamento é de outra casa. O pagamento fica pendente e só abate a dívida quando
            quem recebe confirmar. Enquanto estiver pendente, você pode removê-lo em Pagamentos.
          </p>
        )}

        <Campo rotulo="Data da baixa" auxilio="Quando o dinheiro se moveu de verdade.">
          {(id) => <Input id={id} name="dataDaBaixa" type="date" defaultValue={hoje()} required />}
        </Campo>

        {/* Só aparece quando há conta cadastrada: um seletor com uma opção vazia é ruído
            para quem ainda não usa contas. */}
        {(contas.data?.contas.length ?? 0) > 0 && (
          <Campo rotulo="Conta" auxilio="Por onde o dinheiro passou. O saldo dela acompanha.">
            {(id) => (
              <Select id={id} name="contaId" defaultValue="">
                <option value="">Não informar</option>
                {contas.data?.contas.map((conta) => (
                  <option key={conta.id} value={conta.id}>
                    {conta.nome}
                  </option>
                ))}
              </Select>
            )}
          </Campo>
        )}

        {/* O valor vem preenchido com o que falta, e continua editável. Pagar a mais é
            juros ou multa; a menos, ou é desconto ou é parcela — e essa é a única das duas
            que o sistema não tem como deduzir sozinho. */}
        <Campo rotulo="Valor pago" auxilio="Vem com o valor do título. Mude se pagou outro valor.">
          {(id) => (
            <Input
              id={id}
              type="number"
              step="0.01"
              min="0.01"
              inputMode="decimal"
              value={valorPago}
              onChange={(evento) => setValorPago(evento.target.value)}
              placeholder={lancamento?.restante ?? ''}
              required={false}
            />
          )}
        </Campo>

        {diferenca > 0 && (
          <p className="text-sm text-atencao">
            {formatarValor(deCentavos(diferenca))} a mais que o título — juros ou multa. O título
            fica quitado.
          </p>
        )}

        {diferenca < 0 && (
          <div className="flex flex-col gap-2 rounded-padrao border border-borda bg-superficie-2 p-3">
            <p className="text-sm text-texto">
              {formatarValor(deCentavos(-diferenca))} a menos que o título. O que aconteceu?
            </p>

            <label className="flex min-h-11 cursor-pointer items-center gap-2 text-sm text-texto">
              <input
                type="radio"
                name="diferenca"
                checked={quitar}
                onChange={() => setQuitar(true)}
                className="h-4 w-4"
              />
              Desconto — o título está quitado
            </label>

            <label className="flex min-h-11 cursor-pointer items-center gap-2 text-sm text-texto">
              <input
                type="radio"
                name="diferenca"
                checked={!quitar}
                onChange={() => setQuitar(false)}
                className="h-4 w-4"
              />
              Paguei só uma parte — o resto continua devendo
            </label>
          </div>
        )}

        {erro && (
          <p role="alert" className="text-sm text-negativo">
            {erro}
          </p>
        )}

        <Button type="submit" largura="cheia" disabled={darBaixa.isPending}>
          {darBaixa.isPending ? 'Registrando…' : 'Registrar baixa'}
        </Button>
      </form>
    </Painel>
  );
}
