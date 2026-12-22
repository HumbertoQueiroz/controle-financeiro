import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import type { EspacoResumo, PapelNoEspaco } from '@controle/shared';
import { api, definirEspacoAtivo, obterEspacoAtivo } from '@/lib/api';

export function useEspacos() {
  return useQuery({
    queryKey: ['espacos'],
    queryFn: () => api.get<EspacoResumo[]>('/espacos'),
    staleTime: 60_000,
  });
}

/** O espaço em que a pessoa está: o escolhido nesta aba, ou o padrão da conta. */
export function useEspacoAtivo(): EspacoResumo | null {
  const { data } = useEspacos();

  if (!data) return null;

  const escolhido = obterEspacoAtivo();

  return (
    data.find((espaco) => espaco.id === escolhido) ?? data.find((e) => e.padrao) ?? data[0] ?? null
  );
}

/**
 * O que o papel no espaço ativo permite, para esconder o que a API recusaria.
 *
 * Esconder é cortesia, não segurança: a API confere o papel em toda chamada. O ponto é não
 * oferecer um botão que só serve para mostrar "acesso negado".
 */
export function usePapel(): {
  papel: PapelNoEspaco | null;
  podeEditar: boolean;
  podePedirAlteracao: boolean;
  ehDono: boolean;
} {
  const papel = useEspacoAtivo()?.papel ?? null;

  return {
    papel,
    // Enquanto a lista carrega, assume que pode: piscar os botões sumindo e voltando para
    // quem é editor — o caso comum — seria pior que o raro clique recusado do leitor.
    podeEditar: papel === null || papel === 'OWNER' || papel === 'EDITOR',
    podePedirAlteracao: papel === 'COLLABORATOR',
    ehDono: papel === 'OWNER',
  };
}

/**
 * Troca de casa. Tudo em cache é dado do espaço anterior, então sai tudo: mostrar por um
 * instante as contas de uma casa com o nome da outra no topo é o tipo de confusão que faz
 * alguém duvidar do que está vendo.
 */
export function useTrocarEspaco() {
  const clienteDeQuery = useQueryClient();
  const navegar = useNavigate();

  return (id: string) => {
    definirEspacoAtivo(id);
    clienteDeQuery.clear();
    navegar('/app');
  };
}
