import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { AcessoAoCartao } from '@controle/shared';
import { api } from '@/lib/api';
import { PontoDeCor } from '@/components/ui/ponto-de-cor';

/**
 * Quem da casa vê o vencimento e o limite do cartão, pessoa a pessoa.
 *
 * Só o titular tem esta seção: a API recusa a consulta para qualquer outro, e então ela
 * simplesmente não aparece. Cada chave salva sozinha — é uma liberação, não um campo do
 * cadastro do cartão, e não deveria depender do Salvar do formulário ao lado.
 */
export function QuemUsaOCartao({ cartaoId }: { cartaoId: string }) {
  const clienteDeQuery = useQueryClient();
  const chave = ['acessos-do-cartao', cartaoId];

  const acessos = useQuery({
    queryKey: chave,
    queryFn: () => api.get<AcessoAoCartao[]>(`/cartoes/${cartaoId}/acessos`),
    retry: false,
  });

  const mudar = useMutation({
    mutationFn: (acesso: AcessoAoCartao) =>
      api.put<AcessoAoCartao>(`/cartoes/${cartaoId}/acessos/${acesso.usuarioId}`, {
        verVencimento: acesso.verVencimento,
        verLimite: acesso.verLimite,
      }),
    onMutate: (acesso) =>
      clienteDeQuery.setQueryData<AcessoAoCartao[]>(chave, (lista) =>
        lista?.map((item) => (item.usuarioId === acesso.usuarioId ? acesso : item)),
      ),
    onSettled: () => clienteDeQuery.invalidateQueries({ queryKey: chave }),
  });

  if (!acessos.data || acessos.data.length === 0) return null;

  return (
    <section className="flex flex-col gap-2 border-t border-borda pt-4">
      <div className="flex flex-col gap-0.5">
        <h3 className="text-sm font-medium text-texto">Quem usa este cartão</h3>
        <p className="text-xs text-texto-suave">
          Quem é da casa vê só o nome do cartão e quanto gastou nele. O vencimento e o limite
          disponível aparecem para quem você liberar.
        </p>
      </div>

      <ul className="flex flex-col gap-1">
        {acessos.data.map((acesso) => (
          <li
            key={acesso.usuarioId}
            className="flex flex-col gap-1 rounded-padrao bg-superficie-2 p-3"
          >
            <p className="flex items-center gap-2 text-sm font-medium text-texto">
              <PontoDeCor cor={acesso.cor} />
              {acesso.nome}
            </p>

            <div className="flex flex-wrap gap-x-4">
              <label className="flex min-h-11 cursor-pointer items-center gap-2 text-sm text-texto">
                <input
                  type="checkbox"
                  className="h-4 w-4"
                  checked={acesso.verVencimento}
                  onChange={(evento) =>
                    mudar.mutate({ ...acesso, verVencimento: evento.target.checked })
                  }
                />
                Mostrar vencimento
              </label>

              <label className="flex min-h-11 cursor-pointer items-center gap-2 text-sm text-texto">
                <input
                  type="checkbox"
                  className="h-4 w-4"
                  checked={acesso.verLimite}
                  onChange={(evento) =>
                    mudar.mutate({ ...acesso, verLimite: evento.target.checked })
                  }
                />
                Mostrar limite disponível
              </label>
            </div>
          </li>
        ))}
      </ul>

      {mudar.isError && (
        <p role="alert" className="text-sm text-negativo">
          Não foi possível salvar a liberação.
        </p>
      )}
    </section>
  );
}
