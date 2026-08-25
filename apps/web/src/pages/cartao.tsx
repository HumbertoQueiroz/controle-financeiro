import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Trash, UploadSimple } from '@phosphor-icons/react';
import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import type {
  Cartao as TipoDeCartao,
  Fatura,
  Importacao,
  ResultadoDaExclusao,
} from '@controle/shared';
import { formatarValor } from '@controle/shared';
import { api } from '@/lib/api';
import { cn, formatarData, formatarMes } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Cartao, TituloDaSecao } from '@/components/ui/cartao';
import { Carregando, Erro, Vazio } from '@/components/ui/estados';
import { Painel } from '@/components/ui/painel';
import { SecaoRecolhivel } from '@/components/ui/secao-recolhivel';
import { Valor } from '@/components/ui/valor';
import { AssistenteDeImportacao } from '@/features/cartao/assistente-de-importacao';

const ROTULO_DO_STATUS: Record<Fatura['status'], string> = {
  OPEN: 'Em aberto',
  CLOSED: 'Fechada',
  PAID: 'Paga',
};

export function DetalheDoCartao() {
  const { id = '' } = useParams();
  const [importando, setImportando] = useState(false);

  const cartoes = useQuery({
    queryKey: ['cartoes'],
    queryFn: () => api.get<TipoDeCartao[]>('/cartoes'),
  });

  const faturas = useQuery({
    queryKey: ['faturas', id],
    queryFn: () => api.get<Fatura[]>(`/cartoes/${id}/faturas`),
  });

  const cartao = cartoes.data?.find((item) => item.id === id);
  const { proxima, futuras, antigas } = separarFaturas(faturas.data ?? []);

  return (
    <>
      <TituloDaSecao
        titulo="Faturas"
        descricao={
          cartao
            ? `${cartao.nome} · fecha dia ${cartao.diaDeFechamento}, vence dia ${cartao.diaDeVencimento}${cartao.compartilhado ? ' · compartilhado' : ''}`
            : undefined
        }
        voltar={{ para: '/app/cartoes', rotulo: 'Cartões' }}
        acao={
          <Button onClick={() => setImportando(true)}>
            <UploadSimple size={18} aria-hidden />
            Importar CSV
          </Button>
        }
      />

      {faturas.isLoading && <Carregando />}
      {faturas.isError && (
        <Erro mensagem="Não foi possível carregar" aoTentarDeNovo={() => faturas.refetch()} />
      )}

      {faturas.data?.length === 0 && (
        <Vazio
          titulo="Nenhuma fatura ainda"
          descricao="Importe o CSV da fatura do seu banco para ver os lançamentos aqui."
          acao={<Button onClick={() => setImportando(true)}>Importar CSV</Button>}
        />
      )}

      {faturas.data && faturas.data.length > 0 && (
        <div className="flex flex-col gap-3">
          {/* A próxima fatura sozinha e em destaque, o resto recolhido.

              É a única que responde a pergunta que traz alguém a esta tela: quanto vou pagar
              agora. Numa lista plana de doze meses ela era só a primeira linha, do mesmo
              tamanho da fatura de janeiro do ano passado. */}
          {proxima && (
            <div className="flex flex-col gap-1">
              <p className="text-sm font-medium text-texto-suave">Próxima fatura</p>
              <ItemDeFatura fatura={proxima} destacada />
            </div>
          )}

          <SecaoRecolhivel titulo="Próximas faturas" quantidade={futuras.length}>
            <ListaDeFaturas faturas={futuras} />
          </SecaoRecolhivel>

          <SecaoRecolhivel titulo="Faturas antigas" quantidade={antigas.length}>
            <ListaDeFaturas faturas={antigas} />
          </SecaoRecolhivel>
        </div>
      )}

      <HistoricoDeImportacoes cartaoId={id} />

      <AssistenteDeImportacao
        aberto={importando}
        aoFechar={() => setImportando(false)}
        cartoes={cartoes.data ?? []}
        // Sem isto, a importação aberta daqui caía no primeiro cartão da lista, e não no
        // cartão desta tela — o extrato ia para a fatura de outro cartão sem nada na tela
        // desmentir a expectativa de quem clicou.
        cartaoInicial={id}
      />
    </>
  );
}

/**
 * A próxima fatura, as que vêm depois dela e as que já passaram.
 *
 * "Próxima" é a **não paga de menor vencimento**, o que inclui uma atrasada. Não é engano:
 * uma fatura vencida e em aberto é exatamente a próxima que se tem de pagar, e escondê-la em
 * "antigas" para pôr a do mês que vem no destaque seria mostrar a conta errada.
 *
 * Todas pagas, a próxima é a de mês mais recente — o cartão está em dia, e o que interessa
 * então é a última fatura fechada.
 *
 * A partição é pelo **mês de referência** e não pelo vencimento: é o mês que a tela mostra em
 * cada linha, e dividir por um critério que não aparece deixaria a ordem inexplicável.
 */
function separarFaturas(faturas: Fatura[]) {
  if (faturas.length === 0) return { proxima: null, futuras: [], antigas: [] };

  const porVencimento = (a: Fatura, b: Fatura) =>
    new Date(a.vencimento).getTime() - new Date(b.vencimento).getTime();

  const emAberto = faturas.filter((fatura) => fatura.status !== 'PAID').sort(porVencimento);
  // Nada em aberto: a lista chega do servidor por mês decrescente, então a primeira é a mais
  // recente — a última fatura fechada, que é o que interessa num cartão em dia.
  const proxima = emAberto[0] ?? faturas[0]!;

  const resto = faturas.filter((fatura) => fatura.id !== proxima.id);

  return {
    proxima,
    // Crescente nas futuras: a primeira da lista é a que vem logo depois da próxima, e é ela
    // que interessa antes das de seis meses à frente. Nas antigas, o inverso — a mais recente
    // primeiro, porque procurar no histórico começa pelo que passou há menos tempo.
    futuras: resto
      .filter((fatura) => fatura.mesDeReferencia > proxima.mesDeReferencia)
      .sort((a, b) => a.mesDeReferencia.localeCompare(b.mesDeReferencia)),
    antigas: resto
      .filter((fatura) => fatura.mesDeReferencia < proxima.mesDeReferencia)
      .sort((a, b) => b.mesDeReferencia.localeCompare(a.mesDeReferencia)),
  };
}

function ListaDeFaturas({ faturas }: { faturas: Fatura[] }) {
  return (
    <ul className="flex flex-col gap-2">
      {faturas.map((fatura) => (
        <li key={fatura.id}>
          <ItemDeFatura fatura={fatura} />
        </li>
      ))}
    </ul>
  );
}

function ItemDeFatura({ fatura, destacada }: { fatura: Fatura; destacada?: boolean }) {
  return (
    <Link to={`/app/faturas/${fatura.id}`}>
      <Cartao
        className={cn(
          'flex min-h-14 items-center justify-between gap-3 p-4 transition-colors hover:bg-superficie-2',
          destacada && 'border-destaque',
        )}
      >
        <div className="flex flex-col gap-0.5">
          <p className="font-medium capitalize text-texto">{formatarMes(fatura.mesDeReferencia)}</p>
          {/* As duas datas da fatura: quando fecha e quando vence. */}
          <p className="text-xs text-texto-suave">
            {ROTULO_DO_STATUS[fatura.status]} · fecha {formatarData(fatura.fechamento)} · vence{' '}
            {formatarData(fatura.vencimento)}
          </p>
        </div>

        {/* O realizado em destaque e o previsto abaixo, menor.

            O total sozinho mentia por omissão nas faturas à frente: a de dezembro é quase
            toda parcela futura, e o número grande dava a entender que o cartão já cobrou
            aquilo. Quem confere com o extrato do banco precisa saber qual parte comparar. */}
        <div className="flex shrink-0 flex-col items-end gap-0.5">
          <Valor valor={fatura.totalRealizado} />

          {fatura.totalPrevisto !== '0.00' && (
            <span className="text-xs tabular-nums text-texto-suave">
              + {formatarValor(fatura.totalPrevisto)} previsto
            </span>
          )}
        </div>
      </Cartao>
    </Link>
  );
}

/**
 * O que já foi importado neste cartão, e o caminho de volta.
 *
 * Existe pelo desfazer. Importar o arquivo errado, ou para o mês errado, é um erro fácil de
 * cometer e caro de corrigir à mão: são dezenas de lançamentos, mais as parcelas projetadas
 * nas faturas dos meses seguintes.
 */
function HistoricoDeImportacoes({ cartaoId }: { cartaoId: string }) {
  const clienteDeQuery = useQueryClient();
  const [confirmando, setConfirmando] = useState<Importacao | null>(null);
  const [erro, setErro] = useState<string | null>(null);

  const importacoes = useQuery({
    queryKey: ['importacoes', cartaoId],
    queryFn: () => api.get<Importacao[]>(`/cartoes/${cartaoId}/importacoes`),
  });

  const excluir = useMutation({
    mutationFn: (importacaoId: string) =>
      api.delete<ResultadoDaExclusao>(`/cartoes/${cartaoId}/importacoes/${importacaoId}`),
    onSuccess: async () => {
      setErro(null);
      setConfirmando(null);
      await Promise.all([
        clienteDeQuery.invalidateQueries({ queryKey: ['importacoes', cartaoId] }),
        clienteDeQuery.invalidateQueries({ queryKey: ['faturas'] }),
        clienteDeQuery.invalidateQueries({ queryKey: ['parcelamentos'] }),
        clienteDeQuery.invalidateQueries({ queryKey: ['orcamento'] }),
        clienteDeQuery.invalidateQueries({ queryKey: ['resumo'] }),
      ]);
    },
    onError: (falha) =>
      setErro(falha instanceof Error ? falha.message : 'Não foi possível excluir'),
  });

  if (!importacoes.data || importacoes.data.length === 0) return null;

  return (
    <section className="flex flex-col gap-2">
      <h2 className="text-sm font-semibold text-texto">Importações</h2>

      <ul className="flex flex-col gap-2">
        {importacoes.data.map((importacao) => (
          <li key={importacao.id}>
            <Cartao className="flex min-h-14 items-center justify-between gap-3 p-4">
              <div className="flex min-w-0 flex-col gap-0.5">
                <p className="truncate text-sm text-texto">{importacao.fileName}</p>
                <p className="text-xs text-texto-suave">
                  {formatarData(importacao.createdAt)} · {importacao.rowsInserted} lançamento(s)
                  {importacao.rowsSkipped > 0 ? ` · ${importacao.rowsSkipped} já existiam` : ''}
                </p>
              </div>

              <Button
                variante="fantasma"
                tamanho="icone"
                aria-label={`Excluir importação de ${importacao.fileName}`}
                onClick={() => {
                  setErro(null);
                  setConfirmando(importacao);
                }}
              >
                <Trash size={18} aria-hidden />
              </Button>
            </Cartao>
          </li>
        ))}
      </ul>

      <Painel
        aberto={confirmando !== null}
        aoFechar={() => setConfirmando(null)}
        titulo="Excluir importação"
        descricao="Isto apaga o que esta importação criou. As outras importações continuam como estão."
      >
        <div className="flex flex-col gap-4">
          <p className="text-sm text-texto">
            Serão apagados os lançamentos de <strong>{confirmando?.fileName}</strong>, as parcelas
            que ela projetou nas faturas seguintes e o pagamento que ela registrou.
          </p>

          <p className="text-sm text-texto-suave">
            As faturas são recalculadas, e as que ficarem sem nenhum lançamento saem da lista.
          </p>

          {erro && (
            <p role="alert" className="text-sm text-negativo">
              {erro}
            </p>
          )}

          <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <Button variante="secundaria" onClick={() => setConfirmando(null)}>
              Cancelar
            </Button>

            <Button
              variante="destrutiva"
              onClick={() => excluir.mutate(confirmando!.id)}
              disabled={excluir.isPending}
            >
              {excluir.isPending ? 'Excluindo…' : 'Excluir importação'}
            </Button>
          </div>
        </div>
      </Painel>
    </section>
  );
}
