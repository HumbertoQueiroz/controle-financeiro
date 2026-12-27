import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Check, X } from '@phosphor-icons/react';
import { useMemo, useState } from 'react';
import {
  formatarValor,
  ROTULO_DA_FORMA_DE_PAGAMENTO,
  type Categoria,
  type FormaDePagamento,
  type Pessoa,
  type Solicitacao,
} from '@controle/shared';
import { api } from '@/lib/api';
import { erroDaFalha, useEnvioUnico } from '@/lib/erros';
import { formatarData, formatarMomento } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Cartao, TituloDaSecao } from '@/components/ui/cartao';
import { Carregando, Erro, Vazio } from '@/components/ui/estados';
import { Campo } from '@/components/ui/campo';
import { Painel } from '@/components/ui/painel';
import { CLASSE_DA_AREA_DE_TEXTO } from '@/features/lancamentos/painel-de-lancamento';

const ROTULO_DA_SITUACAO: Record<Solicitacao['situacao'], string> = {
  PENDING: 'Aguardando',
  APPROVED: 'Aprovada',
  REJECTED: 'Recusada',
};

/** Os nomes dos campos como a pessoa os lê na tela de lançamento. */
const ROTULO_DO_CAMPO: Record<string, string> = {
  descricao: 'Descrição',
  valor: 'Valor',
  vencimento: 'Vencimento',
  formaDePagamento: 'Forma de pagamento',
  observacao: 'Observação',
  categoriaId: 'Categoria',
  pessoaId: 'Pessoa',
  contraparte: 'Contraparte',
};

/** Nome por id das pessoas e categorias da casa, para ler a proposta. */
interface NomesDaCasa {
  pessoas: Map<string, string>;
  categorias: Map<string, string>;
}

/**
 * O valor proposto, como a tela de lançamento o mostraria.
 *
 * A proposta chega como foi enviada: data em ISO, valor com ponto, forma de pagamento pelo
 * código. Mostrar isso cru — `2026-03-03T00:00:00.000Z`, `150.5`, `CASH` — obrigaria quem
 * decide a traduzir de cabeça antes de aprovar.
 */
function valorLegivel(campo: string, valor: unknown, nomes: NomesDaCasa): string {
  // Pessoa e categoria chegam pelo id. Aprovar "Pessoa: trocar" é aprovar sem saber para
  // quem; o nome vem das listas da casa, e o que não estiver nelas (ficha que só o outro vê,
  // categoria arquivada fora da lista) fica genérico em vez de mostrar um uuid.
  if (campo === 'pessoaId') {
    if (valor === null) return 'remover';
    return nomes.pessoas.get(String(valor)) ?? 'outra pessoa';
  }

  if (campo === 'categoriaId') {
    if (valor === null) return 'remover';
    return nomes.categorias.get(String(valor)) ?? 'outra categoria';
  }

  if (valor === null || valor === undefined || valor === '') return 'apagar';

  if (campo === 'vencimento') {
    const data = new Date(String(valor));

    return Number.isNaN(data.getTime()) ? String(valor) : formatarData(data);
  }

  if (campo === 'valor') {
    const numero = Number(valor);

    return Number.isFinite(numero) ? formatarValor(numero) : String(valor);
  }

  if (campo === 'formaDePagamento') {
    return ROTULO_DA_FORMA_DE_PAGAMENTO[valor as FormaDePagamento] ?? String(valor);
  }

  return String(valor);
}

/**
 * Pedidos de alteração: os que eu fiz e os que esperam a minha decisão.
 *
 * Aprovar aplica a mudança na hora, pela mesma edição de lançamento; recusar só registra a
 * resposta. Nos dois casos quem pediu vê o resultado aqui.
 */
export function Solicitacoes() {
  const clienteDeQuery = useQueryClient();
  const [erro, setErro] = useState<string | null>(null);
  const enviarUmaVez = useEnvioUnico();

  const lista = useQuery({
    queryKey: ['solicitacoes', 'todas'],
    queryFn: () => api.get<Solicitacao[]>('/solicitacoes'),
  });

  // A recusa pode levar uma justificativa; quem pediu a lê na resposta e no aviso.
  const [recusando, setRecusando] = useState<Solicitacao | null>(null);
  const [justificativa, setJustificativa] = useState('');

  const decidir = useMutation({
    mutationFn: ({
      id,
      aprovar,
      observacao,
    }: {
      id: string;
      aprovar: boolean;
      observacao?: string;
    }) =>
      api.post(`/solicitacoes/${id}/${aprovar ? 'aprovar' : 'recusar'}`, {
        ...(observacao?.trim() && { observacao: observacao.trim() }),
      }),
    onSuccess: async () => {
      setErro(null);
      setRecusando(null);
      await clienteDeQuery.invalidateQueries({ queryKey: ['solicitacoes'] });
      await clienteDeQuery.invalidateQueries({ queryKey: ['lancamentos'] });
    },
    onError: (falha) => setErro(erroDaFalha(falha).mensagem),
  });

  // As mesmas listas que os seletores já buscam (mesma chave, mesmo cache).
  const pessoas = useQuery({ queryKey: ['pessoas'], queryFn: () => api.get<Pessoa[]>('/pessoas') });
  const categorias = useQuery({
    queryKey: ['categorias'],
    queryFn: () => api.get<Categoria[]>('/categorias'),
  });
  const nomes = useMemo<NomesDaCasa>(
    () => ({
      pessoas: new Map((pessoas.data ?? []).map((pessoa) => [pessoa.id, pessoa.nome])),
      categorias: new Map(
        (categorias.data ?? []).map((categoria) => [categoria.id, categoria.nome]),
      ),
    }),
    [pessoas.data, categorias.data],
  );

  const pendentesParaMim = lista.data?.filter((item) => item.possoDecidir) ?? [];
  const demais = lista.data?.filter((item) => !item.possoDecidir) ?? [];

  return (
    <>
      <TituloDaSecao
        titulo="Solicitações"
        descricao="Pedidos de alteração em lançamentos. Quem está no lançamento aprova ou recusa."
        voltar={{ para: '/app/mais', rotulo: 'Mais' }}
      />

      {erro && (
        <p role="alert" className="text-sm text-negativo">
          {erro}
        </p>
      )}

      {lista.isLoading && <Carregando />}
      {lista.isError && (
        <Erro mensagem="Não foi possível carregar" aoTentarDeNovo={() => lista.refetch()} />
      )}

      {lista.data?.length === 0 && (
        <Vazio
          titulo="Nenhuma solicitação"
          descricao="Quando alguém pedir para corrigir um lançamento seu, o pedido aparece aqui."
        />
      )}

      {pendentesParaMim.length > 0 && (
        <section className="flex flex-col gap-3">
          <TituloDaSecao titulo="Esperando você" />
          <ul className="flex flex-col gap-2">
            {pendentesParaMim.map((item) => (
              <li key={item.id}>
                <CartaoDaSolicitacao item={item} nomes={nomes}>
                  <div className="flex flex-wrap gap-2 border-t border-borda pt-3">
                    <Button
                      tamanho="pequeno"
                      disabled={decidir.isPending}
                      onClick={() =>
                        enviarUmaVez(() => decidir.mutateAsync({ id: item.id, aprovar: true }))
                      }
                    >
                      <Check size={16} aria-hidden />
                      {item.contestacao ? 'Aceitar, a compra é minha' : 'Aprovar e aplicar'}
                    </Button>
                    <Button
                      variante="secundaria"
                      tamanho="pequeno"
                      disabled={decidir.isPending}
                      onClick={() => {
                        setJustificativa('');
                        setRecusando(item);
                      }}
                    >
                      <X size={16} aria-hidden />
                      Recusar
                    </Button>
                  </div>
                </CartaoDaSolicitacao>
              </li>
            ))}
          </ul>
        </section>
      )}

      {demais.length > 0 && (
        <section className="flex flex-col gap-3">
          <TituloDaSecao titulo="Histórico" />
          <ul className="flex flex-col gap-2">
            {demais.map((item) => (
              <li key={item.id}>
                <CartaoDaSolicitacao item={item} nomes={nomes} />
              </li>
            ))}
          </ul>
        </section>
      )}

      <Painel
        aberto={recusando !== null}
        aoFechar={() => setRecusando(null)}
        titulo="Recusar pedido"
        descricao={recusando?.lancamento}
        rodape={
          <div className="flex gap-2">
            <Button variante="secundaria" largura="cheia" onClick={() => setRecusando(null)}>
              Cancelar
            </Button>
            <Button
              largura="cheia"
              disabled={decidir.isPending}
              onClick={() =>
                recusando &&
                enviarUmaVez(() =>
                  decidir.mutateAsync({
                    id: recusando.id,
                    aprovar: false,
                    observacao: justificativa,
                  }),
                )
              }
            >
              {decidir.isPending ? 'Recusando…' : 'Recusar'}
            </Button>
          </div>
        }
      >
        <Campo
          rotulo="Justificativa (opcional)"
          auxilio="Quem pediu vê o motivo na resposta e no aviso."
        >
          {(id) => (
            <textarea
              id={id}
              rows={3}
              maxLength={500}
              value={justificativa}
              onChange={(evento) => setJustificativa(evento.target.value)}
              placeholder="Foi no dia em que você usou o cartão no mercado"
              className={CLASSE_DA_AREA_DE_TEXTO}
            />
          )}
        </Campo>
        {erro && (
          <p role="alert" className="text-sm text-negativo">
            {erro}
          </p>
        )}
      </Painel>
    </>
  );
}

function CartaoDaSolicitacao({
  item,
  nomes,
  children,
}: {
  item: Solicitacao;
  nomes: NomesDaCasa;
  children?: React.ReactNode;
}) {
  const campos = Object.entries(item.alteracoes);

  return (
    <Cartao className="flex flex-col gap-3 p-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="flex min-w-0 flex-col gap-0.5">
          <p className="truncate font-medium text-texto">{item.lancamento}</p>
          <p className="text-xs text-texto-suave wrap-anywhere">
            {item.minha ? 'Você pediu' : `${item.pedidaPor} pediu`} em{' '}
            {formatarMomento(item.criadaEm)}
          </p>
        </div>
        <span className="rounded-full bg-superficie-2 px-2 py-1 text-xs text-texto">
          {ROTULO_DA_SITUACAO[item.situacao]}
        </span>
      </div>

      {/* `wrap-anywhere` em todo texto que veio de alguém: uma palavra longa sem espaço,
          numa descrição ou na mensagem, empurraria a página de lado no celular. */}
      <p className="text-sm text-texto wrap-anywhere">“{item.mensagem}”</p>

      {/* A contestação não propõe campo nenhum: o que se decide é de quem é a compra. */}
      {item.contestacao && (
        <p className="text-xs text-texto-suave">
          {item.minha ? 'Você disse' : `${item.pedidaPor} disse`} que não fez esta compra do cartão.
          Aceitar tira a compra da conta de quem pediu, e ela volta a ser só do titular na fatura.
        </p>
      )}

      {campos.length > 0 && (
        <ul className="flex flex-col gap-1 text-xs text-texto-suave">
          {campos.map(([campo, valor]) => (
            <li key={campo} className="wrap-anywhere">
              <strong className="text-texto">{ROTULO_DO_CAMPO[campo] ?? campo}:</strong>{' '}
              <span className={campo === 'valor' ? 'tabular-nums' : undefined}>
                {valorLegivel(campo, valor, nomes)}
              </span>
            </li>
          ))}
        </ul>
      )}

      {item.situacao !== 'PENDING' && (
        <p className="text-xs text-texto-suave wrap-anywhere">
          {ROTULO_DA_SITUACAO[item.situacao]} por {item.decididaPor}
          {item.decididaEm && ` em ${formatarMomento(item.decididaEm)}`}
          {item.observacao && ` — “${item.observacao}”`}
        </p>
      )}

      {children}
    </Cartao>
  );
}
