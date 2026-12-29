import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Check, CreditCard, Trash } from '@phosphor-icons/react';
import { useState } from 'react';
import type { Parcelamento, Pessoa } from '@controle/shared';
import { deCentavos, formatarValor, paraCentavos } from '@controle/shared';
import { api } from '@/lib/api';
import { useParametroDaUrl } from '@/lib/url';
import { cn, formatarMes } from '@/lib/utils';
import { useAutenticacao } from '@/auth/auth-context';
import { Button } from '@/components/ui/button';
import { Select } from '@/components/ui/campo';
import { Cartao, TituloDaSecao } from '@/components/ui/cartao';
import { Carregando, Erro, Vazio } from '@/components/ui/estados';
import { PainelDeConfirmacao } from '@/components/ui/painel-de-confirmacao';
import { PontoDeCor } from '@/components/ui/ponto-de-cor';
import { Valor } from '@/components/ui/valor';
import { SeletorDePessoa } from '@/features/pessoas/seletor-de-pessoa';

/** Valor do filtro para "quem paga sou eu" — o parcelamento sem responsável definido. */
const MEUS = 'meus';
const TODOS = 'todos';

/**
 * Todos os parcelamentos em curso, num lugar só.
 *
 * A pergunta que esta tela responde é a que não cabe na fatura: quanto ainda falta de cada
 * compra parcelada, e em que meses ela vai continuar aparecendo. Olhando fatura a fatura,
 * isso exigiria abrir doze meses e somar à mão.
 */
export function Parcelamentos() {
  const clienteDeQuery = useQueryClient();
  const { usuario } = useAutenticacao();
  const [confirmando, setConfirmando] = useState<Parcelamento | null>(null);
  const [quemPaga, setQuemPaga] = useParametroDaUrl('quemPaga', TODOS);

  const parcelamentos = useQuery({
    queryKey: ['parcelamentos'],
    queryFn: () => api.get<Parcelamento[]>('/parcelamentos'),
  });

  // A agenda inteira só entra aqui pela cor. Quem monta as opções é a lista carregada, logo
  // abaixo — oferecer toda a agenda daria opções que não escondem nem mostram nada.
  const pessoas = useQuery({ queryKey: ['pessoas'], queryFn: () => api.get<Pessoa[]>('/pessoas') });
  const propria = pessoas.data?.find((pessoa) => pessoa.usuarioId === usuario?.id);
  const corDaPessoa = (pessoaId: string) =>
    pessoas.data?.find((pessoa) => pessoa.id === pessoaId)?.cor ?? null;

  // Uma entrada por responsável que de fato aparece nos parcelamentos, na ordem em que
  // surgem. `Map` porque a mesma pessoa costuma ter várias compras parceladas.
  const responsaveis = new Map<string, string>();
  for (const parcelamento of parcelamentos.data ?? []) {
    if (parcelamento.responsavelPessoaId)
      responsaveis.set(parcelamento.responsavelPessoaId, parcelamento.responsavel ?? 'Sem nome');
  }

  // O filtro na URL pode apontar para alguém que já não paga nada — link antigo, ou troca de
  // responsável desde então. Nesse caso vale "Todos", senão a tela ficaria vazia sem motivo
  // visível e com uma opção selecionada que nem está na lista.
  const filtroValido = quemPaga === TODOS || quemPaga === MEUS || responsaveis.has(quemPaga);
  const filtro = filtroValido ? quemPaga : TODOS;

  const visiveis = (parcelamentos.data ?? []).filter((parcelamento) => {
    if (filtro === TODOS) return true;
    if (filtro === MEUS) return parcelamento.responsavelPessoaId === null;
    return parcelamento.responsavelPessoaId === filtro;
  });

  const corDoFiltro =
    filtro === MEUS ? (propria?.cor ?? null) : filtro === TODOS ? null : corDaPessoa(filtro);

  const invalidar = () =>
    Promise.all([
      clienteDeQuery.invalidateQueries({ queryKey: ['parcelamentos'] }),
      clienteDeQuery.invalidateQueries({ queryKey: ['faturas'] }),
      clienteDeQuery.invalidateQueries({ queryKey: ['orcamento'] }),
    ]);

  const trocarResponsavel = useMutation({
    mutationFn: ({ id, pessoaId }: { id: string; pessoaId: string | null }) =>
      api.patch(`/parcelamentos/${id}`, { responsavelPessoaId: pessoaId }),
    onSuccess: invalidar,
  });

  const excluir = useMutation({
    mutationFn: (id: string) => api.delete(`/parcelamentos/${id}`),
    onSuccess: async () => {
      await invalidar();
      setConfirmando(null);
    },
  });

  return (
    <>
      <TituloDaSecao
        voltar={{ para: '/app/mais', rotulo: 'Mais' }}
        titulo="Parcelamentos"
        descricao="Compras parceladas em curso, com o que já veio e o que ainda vai vir."
      />

      {/* O filtro só aparece quando há alguém além do dono pagando: com todos os
          parcelamentos no próprio nome, ele não teria o que separar. */}
      {responsaveis.size > 0 && (
        <label className="flex items-center gap-2">
          <span className="text-sm text-texto-suave">Quem paga</span>

          {/* O ponto fica fora do select porque `option` nativo só renderiza texto — mesma
              solução do seletor de pessoa usado no rodapé de cada cartão. */}
          <PontoDeCor cor={corDoFiltro} />

          <Select
            aria-label="Filtrar por quem paga"
            value={filtro}
            onChange={(evento) => setQuemPaga(evento.target.value)}
            className="w-auto flex-1 sm:max-w-56"
          >
            <option value={TODOS}>Todos</option>
            <option value={MEUS}>{propria?.nome ?? 'Meus'}</option>

            {[...responsaveis].map(([pessoaId, nome]) => (
              <option key={pessoaId} value={pessoaId}>
                {nome}
              </option>
            ))}
          </Select>
        </label>
      )}

      {parcelamentos.isLoading && <Carregando linhas={3} />}
      {parcelamentos.isError && (
        <Erro mensagem="Não foi possível carregar" aoTentarDeNovo={() => parcelamentos.refetch()} />
      )}

      {parcelamentos.data?.length === 0 && (
        <Vazio
          titulo="Nenhum parcelamento"
          descricao="Compras parceladas aparecem aqui quando você importa a fatura do cartão."
        />
      )}

      {/* Vazio por causa do filtro é outro estado: dizer "nenhum parcelamento" aqui faria a
          tela mentir sobre o que existe, e a saída é voltar para Todos num toque. */}
      {parcelamentos.data && parcelamentos.data.length > 0 && visiveis.length === 0 && (
        <Vazio
          titulo="Nenhum parcelamento de quem você escolheu"
          descricao="Há parcelamentos em curso, mas nenhum é pago por essa pessoa."
          acao={
            <Button variante="secundaria" onClick={() => setQuemPaga(TODOS)}>
              Ver todos
            </Button>
          }
        />
      )}

      {visiveis.length > 0 && (
        <ul className="flex flex-col gap-3">
          {visiveis.map((parcelamento) => (
            <li key={parcelamento.id}>
              <Cartao className="flex flex-col gap-3 p-4">
                <div className="flex items-start justify-between gap-3">
                  <div className="flex min-w-0 flex-col gap-1">
                    {/* Quebra em vez de cortar: no celular o nome da loja e o "Parcela 2/3" do fim
                        são justamente o que distingue uma compra da outra. */}
                    <p className="break-words font-medium text-texto">{parcelamento.descricao}</p>

                    {/* A etiqueta do cartão: olhando um lançamento solto não se sabe em
                        qual cartão a compra foi passada. */}
                    <span className="flex w-fit items-center gap-1 rounded-full bg-superficie-2 px-2 py-0.5 text-xs text-texto-suave">
                      <CreditCard size={12} aria-hidden />
                      {parcelamento.cartao}
                    </span>

                    <p className="text-xs text-texto-suave">
                      Parcela {parcelamento.parcelaAtual} de {parcelamento.quantidadeDeParcelas} ·{' '}
                      {formatarValor(parcelamento.valorDaParcela)} cada ·{' '}
                      {parcelamento.parcelasPagas}{' '}
                      {parcelamento.parcelasPagas === 1 ? 'paga' : 'pagas'}
                    </p>
                  </div>

                  <div className="flex shrink-0 flex-col items-end gap-1">
                    <span className="text-xs text-texto-suave">Total do parcelamento</span>
                    <Valor valor={parcelamento.valorTotal} />
                    {/* Pago e falta na mesma linha, menores: os dois somam o total de cima. */}
                    <span className="flex flex-wrap justify-end gap-x-2 text-xs text-texto-suave">
                      <span>
                        pago{' '}
                        <Valor
                          valor={deCentavos(
                            paraCentavos(parcelamento.valorTotal) -
                              paraCentavos(parcelamento.restante),
                          )}
                          tom="neutro"
                          className="text-xs"
                        />
                      </span>
                      <span>
                        falta <Valor valor={parcelamento.restante} className="text-xs" />
                      </span>
                    </span>
                  </div>
                </div>

                {/* Uma etiqueta por parcela, com o mês da fatura em que ela cai. */}
                <div className="flex flex-wrap gap-1.5 border-t border-borda pt-3">
                  {parcelamento.parcelas.map((parcela) => (
                    <span
                      key={parcela.id}
                      className={cn(
                        'flex items-center gap-1 rounded-full px-2 py-0.5 text-xs',
                        parcela.projetada
                          ? 'border border-dashed border-borda text-texto-suave'
                          : parcela.paga
                            ? 'bg-positivo-suave text-positivo'
                            : 'bg-destaque-suave text-destaque',
                      )}
                      title={
                        parcela.projetada
                          ? 'Ainda não veio no extrato'
                          : parcela.paga
                            ? 'Paga'
                            : 'Já veio no extrato, ainda não paga'
                      }
                    >
                      {/* O ✓ diz "paga" sem depender da cor. */}
                      {parcela.paga && <Check size={12} weight="bold" aria-label="Paga" />}
                      {parcela.numero ? `${parcela.numero}ª · ` : ''}
                      {formatarMes(parcela.fatura)} ·{' '}
                      <span className="tabular-nums">{formatarValor(parcela.valor)}</span>
                    </span>
                  ))}
                </div>

                {/* Compra sua no cartão de outra pessoa: quem paga e as parcelas futuras são com o
                    titular, então aqui só se lê. */}
                {parcelamento.somenteLeitura ? (
                  <p className="border-t border-borda pt-3 text-xs text-texto-suave">
                    Sua parte neste cartão. Quem paga e as parcelas futuras ficam com o titular.
                  </p>
                ) : (
                  <div className="flex flex-col gap-2 border-t border-borda pt-3 sm:flex-row sm:items-end">
                    <label className="flex flex-1 flex-col gap-1">
                      <span className="text-xs text-texto-suave">Quem paga</span>
                      <SeletorDePessoa
                        valor={parcelamento.responsavelPessoaId}
                        aoMudar={(pessoaId) =>
                          trocarResponsavel.mutate({ id: parcelamento.id, pessoaId })
                        }
                        rotulo={`Quem paga ${parcelamento.descricao}`}
                      />
                    </label>

                    <Button
                      variante="fantasma"
                      tamanho="pequeno"
                      onClick={() => {
                        excluir.reset();
                        setConfirmando(parcelamento);
                      }}
                    >
                      <Trash size={16} aria-hidden />
                      Remover parcelas futuras
                    </Button>
                  </div>
                )}
              </Cartao>
            </li>
          ))}
        </ul>
      )}

      <PainelDeConfirmacao
        aberto={confirmando !== null}
        aoFechar={() => setConfirmando(null)}
        titulo="Remover parcelas futuras"
        descricao="Somem as parcelas que o sistema projetou e ainda não apareceram em extrato, junto com as cobranças que elas geraram. As faturas dos meses afetados são recalculadas."
        rotuloDeConfirmar="Remover parcelas futuras"
        rotuloEmAndamento="Removendo…"
        emAndamento={excluir.isPending}
        erro={
          excluir.isError
            ? excluir.error instanceof Error
              ? excluir.error.message
              : 'Não foi possível remover'
            : null
        }
        aoConfirmar={() => excluir.mutate(confirmando!.id)}
      >
        <p className="text-sm text-texto">
          <strong>{confirmando?.descricao}</strong> —{' '}
          {confirmando?.parcelas.filter((parcela) => parcela.projetada).length ?? 0} de{' '}
          {confirmando?.quantidadeDeParcelas} parcelas ainda são projeção.
        </p>

        {/* O que **não** some é a parte que evita o arrependimento: parcela já vinda do
            banco é fato consumado, e mexer nela mudaria o total de faturas passadas. */}
        <p className="text-sm text-texto-suave">
          As parcelas que já vieram no extrato ficam onde estão, e o acompanhamento desta compra sai
          desta tela. Não dá para desfazer, mas a próxima importação da fatura recria as parcelas
          que chegarem.
        </p>
      </PainelDeConfirmacao>
    </>
  );
}
