import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { PencilSimple, Plus } from '@phosphor-icons/react';
import { useState } from 'react';
import { useParams } from 'react-router-dom';
import { useAutenticacao } from '@/auth/auth-context';
import type {
  DetalheDaFatura as Cabecalho,
  LancamentoDaFatura,
  Pessoa,
  RatearLancamento,
} from '@controle/shared';
import { formatarValor, paraCentavos } from '@controle/shared';
import { api } from '@/lib/api';
import { formatarData, formatarMes } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/campo';
import { TituloDaSecao } from '@/components/ui/cartao';
import { Carregando, Erro, Vazio } from '@/components/ui/estados';
import { ListaDeDados, type ColunaDaLista } from '@/components/ui/lista-de-dados';
import { Painel } from '@/components/ui/painel';
import { PontoDeCor } from '@/components/ui/ponto-de-cor';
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

  const [rateando, setRateando] = useState<LancamentoDaFatura | null>(null);
  const [classificando, setClassificando] = useState<LancamentoDaFatura | null>(null);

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
      titulo: 'Rateio',
      render: (item) => (
        <button
          type="button"
          onClick={() => {
            setErro(null);
            setRateando(item);
          }}
          title="Dividir esta compra entre pessoas"
          className="group flex w-fit items-start gap-1.5 text-left text-xs transition-colors hover:text-destaque"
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
          <PencilSimple
            size={12}
            aria-hidden
            className="mt-0.5 shrink-0 text-texto-suave transition-colors group-hover:text-destaque"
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
          className="group flex w-fit items-center gap-1.5 text-left text-xs transition-colors hover:text-destaque"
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
            size={12}
            aria-hidden
            className="shrink-0 text-texto-suave transition-colors group-hover:text-destaque"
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
          descricao="Importe o CSV para preencher esta fatura."
        />
      )}

      {lancamentos.data && lancamentos.data.length > 0 && (
        <ListaDeDados itens={lancamentos.data} colunas={colunas} chaveDoItem={(item) => item.id} />
      )}

      <PainelDeRateio
        lancamento={rateando}
        pessoas={pessoas.data?.filter((pessoa) => pessoa.editavel) ?? []}
        propria={propria ?? null}
        erro={erro}
        salvando={ratear.isPending}
        aoFechar={() => setRateando(null)}
        aoSalvar={(corpo) => rateando && ratear.mutate({ lancamentoId: rateando.id, corpo })}
      />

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
        className="w-fit text-left text-xs font-normal italic text-texto-suave transition-colors hover:text-texto"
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
        className="flex w-fit items-center gap-1 text-xs font-normal text-texto-suave transition-colors hover:text-texto"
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
        className="w-full rounded-padrao border border-borda bg-superficie px-2 py-1 text-xs font-normal text-texto"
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

        <Button variante="fantasma" tamanho="pequeno" onClick={() => setEditando(false)}>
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

          <Button variante="fantasma" tamanho="pequeno" onClick={() => setEditando(false)}>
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
        className="group flex w-fit items-center gap-1.5 text-left transition-colors hover:text-destaque"
      >
        {apelido ?? descricao}

        <PencilSimple
          size={12}
          aria-hidden
          className="shrink-0 text-texto-suave transition-colors group-hover:text-destaque"
        />
      </button>

      {apelido && <span className="text-xs font-normal text-texto-suave">{descricao}</span>}
    </span>
  );
}
