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

/** Os lançamentos com pedido de alteração em aberto, para o selo na lista. */
export function useLancamentosComPedidoPendente(): Set<string> {
  const { data } = useQuery({
    queryKey: ['solicitacoes', 'pendentes'],
    queryFn: () => api.get<Solicitacao[]>('/solicitacoes?pendentes=true'),
    staleTime: 60_000,
  });

  return new Set(data?.map((item) => item.lancamentoId));
}
