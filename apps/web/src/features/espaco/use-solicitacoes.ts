import { useQuery } from '@tanstack/react-query';
import type { Solicitacao } from '@controle/shared';
import { api } from '@/lib/api';

/** Quantas solicitações esperam a decisão de quem está logado. Zero enquanto carrega. */
export function useContagemDeSolicitacoes(): number {
  const { data } = useQuery({
    queryKey: ['solicitacoes', 'contagem'],
    queryFn: () => api.get<{ pendentes: number }>('/solicitacoes/contagem'),
    staleTime: 60_000,
  });

  return data?.pendentes ?? 0;
}

/**
 * Os lançamentos com pedido em aberto, para o selo na lista: o valor diz se o pedido é a
 * contestação de uma compra do cartão ("Não fui eu") ou uma proposta de alteração.
 */
export function useLancamentosComPedidoPendente(): Map<string, { contestacao: boolean }> {
  const { data } = useQuery({
    queryKey: ['solicitacoes', 'pendentes'],
    queryFn: () => api.get<Solicitacao[]>('/solicitacoes?pendentes=true'),
    staleTime: 60_000,
  });

  return new Map(
    data?.map((item) => [item.lancamentoId, { contestacao: item.contestacao }] as const),
  );
}
