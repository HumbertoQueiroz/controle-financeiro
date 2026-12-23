import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { PencilSimple, Plus, Trash } from '@phosphor-icons/react';
import { useState } from 'react';
import { useParams } from 'react-router-dom';
import { useAutenticacao } from '@/auth/auth-context';
import { pessoasEscolhiveis } from '@/features/pessoas/pessoas-escolhiveis';
import type {
  DetalheDaFatura as Cabecalho,
  LancamentoDaFatura,
  Pessoa,
  RatearLancamento,
} from '@controle/shared';
import { deCentavos, formatarValor, paraCentavos, somarCentavos } from '@controle/shared';
import { api } from '@/lib/api';
import { formatarData, formatarMes } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/campo';
import { Cartao, TituloDaSecao } from '@/components/ui/cartao';
import { Carregando, Erro, Vazio } from '@/components/ui/estados';
import { Ficha } from '@/components/ui/ficha';
import { ListaDeDados, type ColunaDaLista } from '@/components/ui/lista-de-dados';
import { Painel } from '@/components/ui/painel';
import { PainelDeConfirmacao } from '@/components/ui/painel-de-confirmacao';
import { PontoDeCor } from '@/components/ui/ponto-de-cor';
import {
  EU,
  SEM_CATEGORIA,
  passaNoFiltro,
  somar,
  somarDe,
} from '@/features/cartao/filtro-da-fatura';
import { PainelDeRateio } from '@/features/cartao/painel-de-rateio';
import { SeletorDeCategoria } from '@/features/categorias/seletor-de-categoria';
import { Valor } from '@/components/ui/valor';

export function DetalheDaFatura() {
  const { id = '' } = useParams();
  const clienteDeQuery = useQueryClient();
  const { usuario } = useAutenticacao();

  // O cabeçalho vem em consulta própria: sem ele a tela não sabe de qual cartão é a fatura,
  // e o voltar não teria destino quando a pessoa chega por link direto ou recarrega a página.
  const fatura = useQuery({
    queryKey: ['fatura', id],
    queryFn: () => api.get<Cabecalho>(`/faturas/${id}`),
  });

  const lancamentos = useQuery({
    queryKey: ['lancamentos', id],
    queryFn: () => api.get<LancamentoDaFatura[]>(`/faturas/${id}/lancamentos`),
  });

  const pessoas = useQuery({ queryKey: ['pessoas'], queryFn: () => api.get<Pessoa[]>('/pessoas') });
  // A opção "Meu" é o apelido do próprio dono — "Eu" por padrão, trocável em Pessoas — e
  // não um texto fixo: dois donos de conta diferentes conferindo a mesma fatura compartilhada
  // devem ver cada um o seu próprio apelido, não uma palavra genérica.
  const propria = pessoas.data?.find((pessoa) => pessoa.usuarioId === usuario?.id);

  /**
   * Os dois filtros da fatura: de quem é o gasto, e em que se gastou.
   *
   * `null` é "tudo". `EU` e `SEM_CATEGORIA` são escolhas de verdade, e não a ausência de
   * escolha: "o que é meu" e "o que ainda não classifiquei" são as duas perguntas que se faz
   * numa fatura de sessenta linhas, e ambas se perdem se o único jeito de chegar nelas for
   * ler a lista inteira.
   */
  const [quemPaga, setQuemPaga] = useState<string | null>(null);
  const [categoria, setCategoria] = useState<string | null>(null);

  const todos = lancamentos.data ?? [];

  // As opções saem da própria fatura, e não do cadastro inteiro: filtrar por uma pessoa que
  // não aparece em lançamento nenhum devolve lista vazia, e uma chip que só sabe esvaziar a
  // tela é ruído.
  const pessoasDaFatura = [
    ...new Map(
      todos.flatMap((item) => item.cotas.map((cota) => [cota.pessoaId, cota] as const)),
    ).values(),
  ].sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR'));

  const categoriasDaFatura = [
    ...new Map(
      todos
        .filter((item) => item.categoriaId)
        .map(
          (item) =>
            [
              item.categoriaId!,
              { id: item.categoriaId!, nome: item.categoriaNome, cor: item.categoriaCor },
            ] as const,
        ),
    ).values(),
  ].sort((a, b) => (a.nome ?? '').localeCompare(b.nome ?? '', 'pt-BR'));

  // "Eu" é toda linha em que sobra alguma parte sua: a que ninguém dividiu e a sua metade da
  // que foi dividida. A compra repassada por inteiro fica de fora, que é o certo — ela passou
  // pelo seu cartão e não é seu gasto.
  const temParteMinha = todos.some((item) => paraCentavos(item.suaParte) !== 0);
  const temSemCategoria = todos.some((item) => !item.categoriaId);

  const filtrados = todos.filter((item) => passaNoFiltro(item, quemPaga, categoria));
  const filtrando = quemPaga !== null || categoria !== null;

  // Com pessoa escolhida, os totais passam a somar **a parte dela** — é o número que bate com
  // o fechamento. Sem pessoa, somam o valor cheio das compras, que é o que a fatura cobra.
  const nomeDoFiltro =
    quemPaga === null
      ? null
      : quemPaga === EU
        ? (propria?.nome ?? 'Eu')
        : (pessoasDaFatura.find((pessoa) => pessoa.pessoaId === quemPaga)?.nome ?? null);

  const totalDe = (itens: LancamentoDaFatura[]) =>
    quemPaga === null ? somar(itens) : somarDe(itens, quemPaga);

  // Por `estimado` e não por `projetado`: a parcela futura não veio no extrato, mas é
  // compromisso firme, e no bloco das dúvidas ela parecia uma.
  const realizados = filtrados.filter((item) => !item.estimado);
  const previstos = filtrados.filter((item) => item.estimado);

  const [rateando, setRateando] = useState<LancamentoDaFatura | null>(null);
  const [classificando, setClassificando] = useState<LancamentoDaFatura | null>(null);
  const [excluindo, setExcluindo] = useState<LancamentoDaFatura | null>(null);

  const ratear = useMutation({
    mutationFn: ({ lancamentoId, corpo }: { lancamentoId: string; corpo: RatearLancamento }) =>
      api.put(`/lancamentos/${lancamentoId}/rateio`, corpo),
    onSuccess: async () => {
      setErro(null);
      setRateando(null);
      await clienteDeQuery.invalidateQueries({ queryKey: ['lancamentos', id] });
      await clienteDeQuery.invalidateQueries({ queryKey: ['resumo'] });
    },
    onError: (falha) => setErro(falha instanceof Error ? falha.message : 'Não foi possível ratear'),
  });

  const [erro, setErro] = useState<string | null>(null);

  const apelidar = useMutation({
    mutationFn: ({ descricao, apelido }: { descricao: string; apelido: string }) =>
      api.put('/fornecedores', { descricao, apelido }),
    onSuccess: () => clienteDeQuery.invalidateQueries({ queryKey: ['lancamentos', id] }),
  });

  const observar = useMutation({
    mutationFn: ({
      lancamentoId,
      observacao,
    }: {
      lancamentoId: string;
      observacao: string | null;
    }) => api.patch(`/lancamentos/${lancamentoId}/observacao`, { observacao }),
    onSuccess: () => clienteDeQuery.invalidateQueries({ queryKey: ['lancamentos', id] }),
  });

  const excluir = useMutation({
    mutationFn: (lancamentoId: string) => api.delete(`/faturas/lancamentos/${lancamentoId}`),
    onSuccess: async () => {
      setExcluindo(null);
      await clienteDeQuery.invalidateQueries({ queryKey: ['lancamentos', id] });
      // O cabeçalho desta tela e a lista de faturas do cartão mostram o total, que acabou de
      // mudar: sem invalidá-las, a linha some da lista e o total continua contando com ela.
      await clienteDeQuery.invalidateQueries({ queryKey: ['fatura', id] });
      await clienteDeQuery.invalidateQueries({ queryKey: ['faturas'] });
      await clienteDeQuery.invalidateQueries({ queryKey: ['resumo'] });
    },
  });

  const categorizar = useMutation({
    mutationFn: ({
      lancamentoId,
      categoriaId,
    }: {
      lancamentoId: string;
      categoriaId: string | null;
    }) => api.patch(`/lancamentos/${lancamentoId}/categoria`, { categoriaId }),
    onSuccess: async () => {
      setClassificando(null);
      await clienteDeQuery.invalidateQueries({ queryKey: ['lancamentos', id] });
    },
  });

  const colunas: ColunaDaLista<LancamentoDaFatura>[] = [
    {
      chave: 'descricao',
      titulo: 'Descrição',
      principal: true,
      render: (item) => (
        <span className="flex flex-col gap-0.5">
          {/* O apelido em destaque e a descrição do banco embaixo. A descrição não
              desaparece: é ela que aparece no extrato, e esconder deixaria a conferência
              impossível. */}
          <NomeDoFornecedor
            descricao={item.descricao}
            apelido={item.apelido}
            aoSalvar={(apelido) => apelidar.mutate({ descricao: item.descricao, apelido })}
          />

          {item.parcelaTotal && (
            <span className="text-xs font-normal text-texto-suave">
              Parcela {item.parcelaNumero} de {item.parcelaTotal}
            </span>
          )}

          {/* A descrição vem do banco e não se edita: ela entra no hash de deduplicação, e
              reescrevê-la faria a reimportação do mesmo extrato criar uma linha nova. A
              observação é o campo que sobra para o contexto. */}
          <ObservacaoEditavel
            valor={item.observacao}
            rotulo={item.descricao}
            aoSalvar={(observacao) => observar.mutate({ lancamentoId: item.id, observacao })}
          />
        </span>
      ),
    },
    { chave: 'data', titulo: 'Data', render: (item) => formatarData(item.data) },
    {
      chave: 'rateio',
      titulo: 'Quem paga',
      render: (item) => (
        <button
          type="button"
          onClick={() => {
            setErro(null);
            setRateando(item);
          }}
          title="Dividir esta compra entre pessoas"
          className="group flex min-h-11 w-fit items-center gap-2 text-left text-sm transition-colors hover:text-destaque md:min-h-0 md:items-start md:gap-1.5 md:text-xs"
        >
          <span className="flex flex-col gap-0.5">
            {item.cotas.length === 0 ? (
              <span className="flex items-center gap-1.5 text-texto-suave">
                <PontoDeCor cor={propria?.cor ?? usuario?.cor ?? null} className="size-2" />
                {propria?.nome ?? 'Eu'}
              </span>
            ) : (
              <>
                {item.cotas.map((cota) => (
                  <span key={cota.pessoaId} className="flex items-center gap-1.5 text-texto">
                    <PontoDeCor cor={cota.cor} className="size-2" />
                    {cota.nome} · {formatarValor(cota.valor)}
                  </span>
                ))}

                {/* A sua parte aparece junto: sem ela, um rateio de R$ 30 entre três mostra
                    duas linhas de R$ 10 e some com os R$ 10 que continuam sendo seus. */}
                {paraCentavos(item.suaParte) > 0 && (
                  <span className="flex items-center gap-1.5 text-texto-suave">
                    <PontoDeCor cor={propria?.cor ?? usuario?.cor ?? null} className="size-2" />
                    {propria?.nome ?? 'Eu'} · {formatarValor(item.suaParte)}
                  </span>
                )}
              </>
            )}
          </span>

          {/* O lápis fica sempre visível, e não só no hover: no celular não existe hover para
              revelar affordance nenhuma, e é no celular que esta fatura é conferida. */}
          {/* 16px no celular, onde o lápis é o que se mira com o dedo; 12px no desktop. */}
          <PencilSimple
            aria-hidden
            className="size-4 shrink-0 md:mt-0.5 md:size-3 text-texto-suave transition-colors group-hover:text-destaque"
          />
        </button>
      ),
    },
    {
      chave: 'categoria',
      titulo: 'Categoria',
      render: (item) => (
        <button
          type="button"
          onClick={() => setClassificando(item)}
          title="Trocar a categoria deste lançamento"
          className="group flex min-h-11 w-fit items-center gap-2 text-left text-sm transition-colors hover:text-destaque md:min-h-0 md:gap-1.5 md:text-xs"
        >
          {item.categoriaNome ? (
            <span className="flex items-center gap-1.5 text-texto">
              <PontoDeCor cor={item.categoriaCor} className="size-2" />
              {item.categoriaNome}
            </span>
          ) : (
            <span className="text-texto-suave">Sem categoria</span>
          )}

          <PencilSimple
            aria-hidden
            className="size-4 shrink-0 md:size-3 text-texto-suave transition-colors group-hover:text-destaque"
          />
        </button>
      ),
    },
    {
      chave: 'valor',
      titulo: 'Valor',
      alinharADireita: true,
      // Estorno vem negativo e o tom automático o mostra em verde com sinal de mais:
      // é crédito, e apresentá-lo igual a uma compra confundiria a conferência.
      render: (item) => (
        <Valor valor={item.valor} tom={Number(item.valor) < 0 ? 'positivo' : 'neutro'} />
      ),
    },
    {
      chave: 'excluir',
      titulo: 'Excluir',
      alinharADireita: true,
      // Uma linha errada no extrato — cobrança indevida, duplicidade que a deduplicação não
      // pegou — antes só saía desfazendo a importação inteira, junto com a classificação e o
      // rateio de todas as outras.
      render: (item) => (
        <Button
          variante="fantasma"
          tamanho="pequeno"
          aria-label={`Excluir ${item.descricao}`}
          title="Excluir esta linha da fatura"
          onClick={() => {
            excluir.reset();
            setExcluindo(item);
          }}
        >
          <Trash size={16} aria-hidden />
        </Button>
      ),
    },
  ];

  return (
    <>
      {/* O destino é o cartão, e não o histórico do navegador: quem chega por link direto de
          um aviso não tem para onde o `history.back()` voltar dentro do app. */}
      <TituloDaSecao
        titulo={fatura.data ? `Fatura de ${formatarMes(fatura.data.mesDeReferencia)}` : 'Fatura'}
        descricao="Marque quem vai te reembolsar — isso gera um a receber daquela pessoa."
        voltar={{
          para: fatura.data ? `/app/cartoes/${fatura.data.cartaoId}` : '/app/cartoes',
          rotulo: fatura.data?.cartao ?? 'Cartões',
        }}
      />

      {lancamentos.isLoading && <Carregando linhas={5} />}
      {lancamentos.isError && (
        <Erro mensagem="Não foi possível carregar" aoTentarDeNovo={() => lancamentos.refetch()} />
      )}

      {lancamentos.data?.length === 0 && (
        <Vazio
          titulo="Fatura sem lançamentos"
          descricao="Importe o CSV ou OFX do banco para preencher esta fatura."
        />
      )}

      {/* Os filtros antes do resumo: com um deles ligado, o resumo passa a falar do recorte,
          e um total que muda embaixo de um filtro que está acima se lê melhor que o
          contrário. */}
      {todos.length > 0 && (pessoasDaFatura.length > 0 || categoriasDaFatura.length > 0) && (
        <div className="flex flex-col gap-2">
          {(pessoasDaFatura.length > 0 || temParteMinha) && (
            <div className="flex flex-wrap gap-2">
              <Ficha rotulo="Todos" ativa={quemPaga === null} aoTocar={() => setQuemPaga(null)} />

              {/* Você é um participante como os outros nesta lista, e com o seu apelido — o
                  mesmo que aparece no rateio e na tela de pessoas. */}
              {temParteMinha && (
                <Ficha
                  rotulo={propria?.nome ?? 'Eu'}
                  cor={propria?.cor ?? null}
                  ativa={quemPaga === EU}
                  aoTocar={() => setQuemPaga(EU)}
                />
              )}

              {pessoasDaFatura.map((pessoa) => (
                <Ficha
                  key={pessoa.pessoaId}
                  rotulo={pessoa.nome}
                  cor={pessoa.cor}
                  ativa={quemPaga === pessoa.pessoaId}
                  aoTocar={() => setQuemPaga(pessoa.pessoaId)}
                />
              ))}
            </div>
          )}

          {/* Segundo eixo, linha própria e variante discreta: misturado com o de cima,
              escolher uma categoria pareceria desmarcar a pessoa. */}
          {(categoriasDaFatura.length > 0 || temSemCategoria) && (
            <div className="flex flex-wrap gap-2">
              <Ficha
                rotulo="Todas as categorias"
                ativa={categoria === null}
                aoTocar={() => setCategoria(null)}
                discreta
              />

              {temSemCategoria && (
                <Ficha
                  rotulo="Sem categoria"
                  ativa={categoria === SEM_CATEGORIA}
                  aoTocar={() => setCategoria(SEM_CATEGORIA)}
                  discreta
                />
              )}

              {categoriasDaFatura.map((item) => (
                <Ficha
                  key={item.id}
                  rotulo={item.nome ?? 'Sem nome'}
                  cor={item.cor}
                  ativa={categoria === item.id}
                  aoTocar={() => setCategoria(item.id)}
                  discreta
                />
              ))}
            </div>
          )}
        </div>
      )}

      {/* O resumo antes da lista: os dois números que a fatura mistura, e o total que eles
          formam. Sem ele, saber quanto do mês já foi cobrado exigia rolar até o fim e somar
          os dois blocos de cabeça.

          Com filtro ligado, os números passam a ser os do recorte — o total da fatura inteira
          seguiria igual enquanto a lista encolhe, e é assim que se lê um número errado.

          Com **pessoa** escolhida, passam a somar a parte dela, e não o valor cheio das
          compras em que ela aparece: é esse o número que bate com o fechamento dela. Somar o
          cheio dava um total maior que o acerto, e nada na tela explicava a diferença. */}
      {fatura.data && lancamentos.data && lancamentos.data.length > 0 && (
        <Cartao className="flex flex-wrap items-center justify-between gap-4 p-4">
          {filtrando ? (
            <>
              <TotalDaFatura
                rotulo={nomeDoFiltro ? `Confirmado de ${nomeDoFiltro}` : 'Confirmado no filtro'}
                valor={totalDe(realizados)}
                destacado
              />
              <TotalDaFatura
                rotulo={nomeDoFiltro ? `Previsto de ${nomeDoFiltro}` : 'Previsto no filtro'}
                valor={totalDe(previstos)}
              />
              <TotalDaFatura
                rotulo={`${filtrados.length} de ${todos.length} lançamentos`}
                valor={totalDe(filtrados)}
              />
            </>
          ) : (
            <>
              <TotalDaFatura rotulo="Confirmado" valor={fatura.data.totalRealizado} destacado />
              <TotalDaFatura rotulo="Previsto" valor={fatura.data.totalPrevisto} />
              <TotalDaFatura rotulo="Total da fatura" valor={fatura.data.total} />
            </>
          )}
        </Cartao>
      )}

      {/* Em "Todos", a parte de cada um lado a lado: é a pergunta que se faz ao abrir a fatura
          ("quanto disto é de cada um?"), e antes exigia tocar pessoa por pessoa no filtro.
          Segue o filtro de categoria, se houver, e cada linha leva ao filtro daquela pessoa. */}
      {quemPaga === null && pessoasDaFatura.length > 0 && filtrados.length > 0 && (
        <Cartao className="flex flex-col gap-1 p-4">
          <h2 className="pb-1 text-sm font-semibold text-texto">Por participante</h2>

          {[
            ...(temParteMinha
              ? [{ id: EU, nome: propria?.nome ?? 'Eu', cor: propria?.cor ?? null }]
              : []),
            ...pessoasDaFatura.map((pessoa) => ({
              id: pessoa.pessoaId,
              nome: pessoa.nome,
              cor: pessoa.cor,
            })),
          ].map((participante) => (
            <button
              key={participante.id}
              type="button"
              onClick={() => setQuemPaga(participante.id)}
              className="-mx-2 flex min-h-11 items-center gap-2 rounded-padrao px-2 text-left text-sm transition-colors hover:bg-superficie-2"
            >
              <PontoDeCor cor={participante.cor} />
              <span className="min-w-0 flex-1 truncate text-texto">{participante.nome}</span>
              <Valor valor={somarDe(filtrados, participante.id)} />
            </button>
          ))}
        </Cartao>
      )}

      {filtrando && filtrados.length === 0 && (
        <Vazio
          titulo="Nada com esse filtro"
          descricao="Nenhum lançamento desta fatura combina com o que você escolheu."
          acao={
            <Button
              variante="secundaria"
              onClick={() => {
                setQuemPaga(null);
                setCategoria(null);
              }}
            >
              Limpar filtros
            </Button>
          }
        />
      )}

      {/* O que já é compromisso, e o que ainda é aposta.

          O corte não é "veio no extrato ou não": é "posso deixar de pagar isso?". A parcela
          4/10 do sofá ainda não apareceu em extrato nenhum e mesmo assim vai ser cobrada,
          no valor que está ali — no bloco das estimativas ela virava dúvida, e o total da
          fatura dizia que dava para não contar com ela. O que de fato pode mudar é a
          assinatura projetada, que é a aposta de que o mês repete o passado. */}
      {realizados.length > 0 && (
        <Bloco
          titulo="Confirmados"
          descricao="Compras do extrato e parcelas já contratadas."
          itens={realizados}
          colunas={colunas}
        />
      )}

      {previstos.length > 0 && (
        <Bloco
          titulo="Previstos"
          descricao="Assinaturas projetadas para este mês. Entram no total da fatura, mas podem mudar."
          itens={previstos}
          colunas={colunas}
        />
      )}

      <PainelDeRateio
        lancamento={rateando}
        pessoas={pessoasEscolhiveis(pessoas.data, usuario?.id)}
        propria={propria ?? null}
        erro={erro}
        salvando={ratear.isPending}
        aoFechar={() => setRateando(null)}
        aoSalvar={(corpo) => rateando && ratear.mutate({ lancamentoId: rateando.id, corpo })}
      />

      <PainelDeConfirmacao
        aberto={excluindo !== null}
        aoFechar={() => setExcluindo(null)}
        titulo="Excluir lançamento"
        descricao="A linha some da fatura e o total é recalculado. As cobranças de rateio que ela gerou são canceladas."
        emAndamento={excluir.isPending}
        erro={
          excluir.isError
            ? excluir.error instanceof Error
              ? excluir.error.message
              : 'Não foi possível excluir'
            : null
        }
        aoConfirmar={() => excluindo && excluir.mutate(excluindo.id)}
      >
        <p className="text-sm text-texto">
          <strong>{excluindo?.apelido ?? excluindo?.descricao}</strong> ·{' '}
          {formatarValor(excluindo?.valor ?? '0')}
        </p>

        {/* Dinheiro que trocou de mãos não se desfaz por aqui: cota já paga faz o servidor
            recusar, e o aviso evita a tentativa. */}
        <p className="text-sm text-texto-suave">
          Não dá para desfazer, mas a próxima importação do mesmo extrato traz a linha de volta.
          Cota de rateio que já foi paga impede a exclusão.
        </p>
      </PainelDeConfirmacao>

      <Painel
        aberto={classificando !== null}
        aoFechar={() => setClassificando(null)}
        titulo="Categoria do lançamento"
        descricao={classificando?.descricao}
        telaCheia
      >
        <SeletorDeCategoria
          rotulo="Categoria"
          valor={classificando?.categoriaId ?? null}
          aoMudar={(categoriaId) =>
            classificando && categorizar.mutate({ lancamentoId: classificando.id, categoriaId })
          }
        />
      </Painel>
    </>
  );
}

/**
 * A observação da linha, escondida atrás de um "+" até existir.
 *
 * Um campo de texto em cada uma das trinta linhas da fatura dobraria a altura da tabela para
 * servir a duas ou três compras. Quando já há observação, ela aparece escrita — é para ser
 * relida meses depois, e esconder atrás de um clique é o mesmo que não a ter.
 */
function TotalDaFatura({
  rotulo,
  valor,
  destacado,
}: {
  rotulo: string;
  valor: string;
  /** O já lançado é o número que se confere com o extrato; ele merece o tamanho. */
  destacado?: boolean;
}) {
  return (
    <div className="flex flex-col gap-0.5">
      <span className="text-xs text-texto-suave">{rotulo}</span>
      <Valor valor={valor} tamanho={destacado ? 'grande' : 'padrao'} />
    </div>
  );
}

/**
 * Um trecho da fatura, com o total ao lado do título.
 *
 * O total por bloco é o que torna a separação útil de verdade: sem ele, saber quanto da
 * fatura é previsão exigiria somar as linhas à mão — que é exatamente a conta que se quer
 * fazer ao comparar com o extrato do banco.
 */
function Bloco({
  titulo,
  descricao,
  itens,
  colunas,
}: {
  titulo: string;
  descricao: string;
  itens: LancamentoDaFatura[];
  colunas: ColunaDaLista<LancamentoDaFatura>[];
}) {
  const total = deCentavos(somarCentavos(itens.map((item) => paraCentavos(item.valor))));

  return (
    <section className="flex flex-col gap-2">
      <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
        <h2 className="text-base font-semibold text-texto">
          {titulo}
          <span className="ml-2 text-xs font-normal text-texto-suave">({itens.length})</span>
        </h2>

        <Valor valor={total} />
      </div>

      <p className="text-xs text-texto-suave">{descricao}</p>

      <ListaDeDados itens={itens} colunas={colunas} chaveDoItem={(item) => item.id} />
    </section>
  );
}

function ObservacaoEditavel({
  valor,
  rotulo,
  aoSalvar,
}: {
  valor: string | null;
  rotulo: string;
  aoSalvar: (observacao: string | null) => void;
}) {
  const [editando, setEditando] = useState(false);
  const [texto, setTexto] = useState(valor ?? '');

  if (!editando) {
    return valor ? (
      <button
        type="button"
        onClick={() => {
          setTexto(valor);
          setEditando(true);
        }}
        className="min-h-11 w-fit text-left text-xs font-normal italic text-texto-suave transition-colors hover:text-texto md:min-h-0"
      >
        {valor}
      </button>
    ) : (
      <button
        type="button"
        onClick={() => setEditando(true)}
        // Sem a cor de destaque: pintado, o "+ observação" chamava mais atenção que o nome
        // do fornecedor, invertendo a hierarquia da linha. Ele é a ação menos importante
        // dela, e fica no tom apagado até o hover.
        className="flex min-h-11 w-fit items-center gap-1 text-xs font-normal text-texto-suave transition-colors hover:text-texto md:min-h-0"
      >
        <Plus size={12} aria-hidden />
        observação
      </button>
    );
  }

  return (
    <span className="flex flex-col gap-1">
      <textarea
        rows={2}
        maxLength={500}
        autoFocus
        aria-label={`Observação de ${rotulo}`}
        value={texto}
        onChange={(evento) => setTexto(evento.target.value)}
        className="w-full rounded-padrao border border-borda bg-superficie px-2 py-1 text-base font-normal text-texto md:text-xs"
      />

      <span className="flex gap-2">
        <Button
          tamanho="pequeno"
          onClick={() => {
            aoSalvar(texto.trim() || null);
            setEditando(false);
          }}
        >
          Salvar
        </Button>

        <Button variante="secundaria" tamanho="pequeno" onClick={() => setEditando(false)}>
          Cancelar
        </Button>
      </span>
    </span>
  );
}

/**
 * O nome do fornecedor: o apelido, se houver, com a descrição do banco embaixo.
 *
 * Renomear aqui vale para **todas** as compras daquele lugar, passadas e futuras — o apelido
 * mora no fornecedor, não na linha. Fazer o contrário obrigaria a corrigir a mesma descrição
 * a cada importação.
 */
function NomeDoFornecedor({
  descricao,
  apelido,
  aoSalvar,
}: {
  descricao: string;
  apelido: string | null;
  aoSalvar: (apelido: string) => void;
}) {
  const [editando, setEditando] = useState(false);
  const [texto, setTexto] = useState(apelido ?? '');

  if (editando) {
    return (
      <span className="flex flex-col gap-1">
        <Input
          autoFocus
          maxLength={60}
          value={texto}
          aria-label={`Apelido de ${descricao}`}
          placeholder={descricao}
          onChange={(evento) => setTexto(evento.target.value)}
          className="text-sm"
        />

        <span className="flex gap-2">
          <Button
            tamanho="pequeno"
            onClick={() => {
              aoSalvar(texto.trim());
              setEditando(false);
            }}
          >
            Salvar
          </Button>

          <Button variante="secundaria" tamanho="pequeno" onClick={() => setEditando(false)}>
            Cancelar
          </Button>
        </span>

        <span className="text-xs font-normal text-texto-suave">
          Vale para todas as compras deste fornecedor. Vazio volta a mostrar a descrição do banco.
        </span>
      </span>
    );
  }

  return (
    <span className="flex flex-col gap-0.5">
      <button
        type="button"
        onClick={() => {
          setTexto(apelido ?? '');
          setEditando(true);
        }}
        title="Dar um apelido a este fornecedor"
        className="group flex min-h-11 w-fit items-center gap-2 text-left transition-colors hover:text-destaque md:min-h-0 md:gap-1.5"
      >
        {apelido ?? descricao}

        <PencilSimple
          aria-hidden
          className="size-4 shrink-0 text-texto-suave md:size-3 transition-colors group-hover:text-destaque"
        />
      </button>

      {apelido && <span className="text-xs font-normal text-texto-suave">{descricao}</span>}
    </span>
  );
}
