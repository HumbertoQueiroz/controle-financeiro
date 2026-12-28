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
import { cn, comMaiuscula, formatarData, formatarMes, formatarMomento } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Cartao, TituloDaSecao } from '@/components/ui/cartao';
import { Carregando, Erro, Vazio } from '@/components/ui/estados';
import { Painel } from '@/components/ui/painel';
import { SecaoRecolhivel } from '@/components/ui/secao-recolhivel';
import { Valor } from '@/components/ui/valor';
import { AssistenteDeImportacao } from '@/features/cartao/assistente-de-importacao';
import { LimiteEmDestaque, temLimite } from '@/features/cartao/limite-do-cartao';
import { TagDaImportacao } from '@/features/cartao/tag-da-importacao';
import { separarFaturas } from '@/features/cartao/faturas';
import { useModoDoMes } from '@/features/configuracoes/mes-inicial';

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
  const [modoDoMes] = useModoDoMes();
  const { proxima, futuras, antigas } = separarFaturas(faturas.data ?? [], modoDoMes);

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
            Importar fatura
          </Button>
        }
      />

      {cartao && <TagDaImportacao em={cartao.ultimaImportacao} />}

      {cartao && (
        <LimiteEmDestaque cartao={cartao} fatura={proxima ?? undefined} anteriores={antigas} />
      )}

      {faturas.isLoading && <Carregando />}
      {faturas.isError && (
        <Erro mensagem="Não foi possível carregar" aoTentarDeNovo={() => faturas.refetch()} />
      )}

      {faturas.data?.length === 0 && (
        <Vazio
          titulo="Nenhuma fatura ainda"
          descricao="Importe a fatura do seu banco, em CSV ou OFX, para ver os lançamentos aqui."
          acao={<Button onClick={() => setImportando(true)}>Importar fatura</Button>}
        />
      )}

      {faturas.data && faturas.data.length > 0 && (
        <div className="flex flex-col gap-3">
          {/* A próxima fatura sozinha e em destaque, o resto recolhido.

              É a única que responde a pergunta que traz alguém a esta tela: quanto vou pagar
              agora. Numa lista plana de doze meses ela era só a primeira linha, do mesmo
              tamanho da fatura de janeiro do ano passado.

              Qual é ela sai de mesDeTrabalho(), a mesma regra da virada do dia 5 usada no
              dashboard e na importação. */}
          {/* Com o resumo do limite no topo, ele já é a porta desta fatura; repetir o mesmo
              número aqui era ruído. Sem limite cadastrado não há resumo, e o cartão fica. */}
          {proxima && !(cartao && temLimite(cartao)) && (
            <div className="flex flex-col gap-1">
              <p className="text-sm font-medium text-texto-suave">Próxima fatura</p>
              <ItemDeFatura fatura={proxima} destacada />
            </div>
          )}

          <SecaoRecolhivel titulo="Próximas faturas" quantidade={futuras.length}>
            <ListaDeFaturas faturas={futuras} />
          </SecaoRecolhivel>

          {/* Fechada, como as próximas. A pergunta que traz alguém a esta tela é quanto vou
              pagar agora; mês passado é consulta, e consulta se abre quando se quer. A
              contagem no título é o que evita ter de abrir para saber se há algo lá. */}
          <SecaoRecolhivel titulo="Faturas anteriores" quantidade={antigas.length}>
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
          <p className="font-medium text-texto">
            {comMaiuscula(formatarMes(fatura.mesDeReferencia))}
          </p>
          {/* As duas datas da fatura: quando fecha e quando vence. */}
          <p className="text-xs text-texto-suave">
            {ROTULO_DO_STATUS[fatura.status]} · fecha {formatarData(fatura.fechamento)} · vence{' '}
            {formatarData(fatura.vencimento)}
          </p>
        </div>

        {/* O que já é compromisso em destaque, e a estimativa abaixo, menor.

            O número de cima inclui as parcelas futuras: a 4/10 do sofá não veio em extrato
            nenhum, mas vai ser cobrada, e pô-la na estimativa faria a fatura de dezembro
            parecer negociável. Embaixo fica só o que pode não acontecer — a assinatura
            projetada —, que é a parte que quem confere com o extrato precisa descontar. */}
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
      {/* Recolhida, e fechada de nascença: o histórico existe para desfazer, que é o caso
          raro. Aberto, ele empurrava as faturas — o motivo de a tela existir — para fora do
          alcance da rolagem no celular. */}
      <SecaoRecolhivel titulo="Importações" quantidade={importacoes.data.length}>
        <ul className="flex flex-col gap-2">
          {importacoes.data.map((importacao) => (
            <li key={importacao.id}>
              <Cartao className="flex min-h-14 items-center justify-between gap-3 p-4">
                <div className="flex min-w-0 flex-col gap-0.5">
                  <p className="truncate text-sm text-texto">{importacao.fileName}</p>
                  <p className="text-xs text-texto-suave">
                    {formatarMomento(importacao.createdAt)} · {importacao.rowsInserted}{' '}
                    lançamento(s)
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
      </SecaoRecolhivel>

      {/* Fora da seção recolhível de propósito: o painel de confirmação não pode depender de
          a seção continuar aberta para existir. */}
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
