import { useQuery } from '@tanstack/react-query';
import { CaretRight } from '@phosphor-icons/react';
import { Link } from 'react-router-dom';
import type { CartaoQueUso } from '@controle/shared';
import { api } from '@/lib/api';
import { formatarData, formatarMes } from '@/lib/utils';
import { Cartao } from '@/components/ui/cartao';
import { PontoDeCor } from '@/components/ui/ponto-de-cor';
import { Valor } from '@/components/ui/valor';
import { TagDaImportacao } from '@/features/cartao/tag-da-importacao';
import { useMesInicial } from '@/features/configuracoes/mes-inicial';

/**
 * Os cartões de outros membros da casa em que você tem compra em aberto.
 *
 * É a resposta para "onde vejo o que gastei no cartão de Fulano": o nome do cartão e a
 * sua parte. Vencimento e limite disponível só aparecem se o titular liberou — e quando não
 * liberou, a API nem os manda.
 */
export function CartoesQueUso() {
  // O mesmo mês em que a tela do cartão abre (Configurações → Datas): o número da lista e o
  // número grande da tela precisam ser o mesmo.
  const mes = useMesInicial();
  const lista = useQuery({
    queryKey: ['cartoes', 'que-uso'],
    queryFn: () => api.get<CartaoQueUso[]>('/cartoes/que-uso'),
  });

  if (!lista.data || lista.data.length === 0) return null;

  return (
    <section className="flex flex-col gap-2">
      <h2 className="text-sm font-medium text-texto-suave">Cartões que você usa</h2>

      <ul className="flex flex-col gap-2">
        {lista.data.map((cartao) => (
          <li key={cartao.id}>
            <Cartao className="p-0 transition-colors hover:bg-superficie-2">
              <Link
                to={`/app/cartoes/que-uso/${cartao.id}`}
                className="flex min-h-14 items-center justify-between gap-3 p-4"
              >
                <div className="flex min-w-0 items-center gap-3">
                  <PontoDeCor cor={cartao.cor} />

                  <div className="flex min-w-0 flex-col gap-0.5">
                    <p className="truncate font-medium text-texto">
                      {cartao.nome} de {cartao.titular}
                    </p>
                    <p className="text-xs text-texto-suave">
                      Sua parte em {formatarMes(mes)}
                      {cartao.vencimento && ` · vence ${formatarData(cartao.vencimento)}`}
                    </p>
                    {/* O total de todos os meses fica embaixo, menor: o número da direita é a
                        conta que vem agora, não a soma do que vence lá na frente. */}
                    <p className="flex flex-wrap items-center gap-x-1 text-xs text-texto-suave">
                      Total em aberto: <Valor valor={cartao.suaParte} className="text-xs" />
                    </p>
                    {cartao.disponivel !== null && (
                      <p className="text-xs text-texto-suave">
                        Limite disponível: <Valor valor={cartao.disponivel} className="text-xs" />
                      </p>
                    )}
                    <TagDaImportacao em={cartao.ultimaImportacao} className="mt-1" />
                  </div>
                </div>

                <span className="flex shrink-0 items-center gap-2">
                  <Valor valor={cartao.porMes.find((item) => item.mes === mes)?.valor ?? '0.00'} />
                  <CaretRight size={16} aria-hidden className="text-texto-suave" />
                </span>
              </Link>
            </Cartao>
          </li>
        ))}
      </ul>

      <p className="text-xs text-texto-suave">
        Toque no cartão para ver as suas compras nele. Em Contas a pagar elas aparecem numa linha só
        por cartão.
      </p>
    </section>
  );
}
