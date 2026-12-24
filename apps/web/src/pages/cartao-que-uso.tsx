import { useQuery } from '@tanstack/react-query';
import { useParams } from 'react-router-dom';
import type { CartaoQueUso, Lancamento } from '@controle/shared';
import { deCentavos, paraCentavos, somarCentavos } from '@controle/shared';
import { api } from '@/lib/api';
import { comMaiuscula, formatarData, formatarMes } from '@/lib/utils';
import { Cartao, TituloDaSecao } from '@/components/ui/cartao';
import { Carregando, Erro, Vazio } from '@/components/ui/estados';
import { Valor } from '@/components/ui/valor';
import { ListaDeLancamentos } from '@/features/lancamentos/lista-de-lancamentos';

/**
 * O cartão de outro membro da casa, visto por quem usa: só as suas compras.
 *
 * Cada compra vem como lançamento seu — a cota é dívida sua —, com categoria, pagamentos e
 * baixa como em contas a pagar. As compras dos outros não chegam: a API filtra pela sua
 * ficha, não pelo cartão. Vencimento e limite só aparecem se o titular liberou.
 */
export function CartaoQueUsoPagina() {
  const { id = '' } = useParams();

  const cartoes = useQuery({
    queryKey: ['cartoes', 'que-uso'],
    queryFn: () => api.get<CartaoQueUso[]>('/cartoes/que-uso'),
  });

  const compras = useQuery({
    queryKey: ['lancamentos', 'cartao-que-uso', id],
    queryFn: () => api.get<Lancamento[]>(`/cartoes/que-uso/${id}/compras`),
  });

  const cartao = cartoes.data?.find((item) => item.id === id);

  // Uma seção por fatura, a mais recente primeiro: é o mesmo corte da fatura do titular.
  const porFatura = new Map<string, Lancamento[]>();
  for (const item of compras.data ?? []) {
    const mes = item.mesDaFatura ?? String(item.vencimento).slice(0, 7);
    porFatura.set(mes, [...(porFatura.get(mes) ?? []), item]);
  }
  const faturas = [...porFatura.entries()].sort(([a], [b]) => b.localeCompare(a));

  return (
    <>
      <TituloDaSecao
        titulo={cartao ? `${cartao.nome} de ${cartao.titular}` : 'Cartão'}
        descricao="Só as suas compras neste cartão. Classifique e pague como as suas outras contas."
        voltar={{ para: '/app/cartoes', rotulo: 'Cartões' }}
      />

      {cartao && (
        <Cartao className="flex flex-col gap-1 p-4">
          <div className="flex items-center justify-between gap-3">
            <span className="text-sm text-texto-suave">Sua parte em aberto</span>
            <Valor valor={cartao.suaParte} />
          </div>
          {cartao.vencimento && (
            <p className="text-xs text-texto-suave">
              Próximo vencimento: {formatarData(cartao.vencimento)}
            </p>
          )}
          {cartao.disponivel !== null && (
            <p className="flex items-center gap-1 text-xs text-texto-suave">
              Limite disponível do cartão: <Valor valor={cartao.disponivel} className="text-xs" />
            </p>
          )}
        </Cartao>
      )}

      {compras.isLoading && <Carregando linhas={3} />}
      {compras.isError && (
        <Erro mensagem="Não foi possível carregar" aoTentarDeNovo={() => compras.refetch()} />
      )}
      {compras.data?.length === 0 && (
        <Vazio
          titulo="Nenhuma compra sua neste cartão"
          descricao="Quando o titular repassar uma compra para você, ela aparece aqui."
        />
      )}

      {faturas.map(([mes, itens]) => (
        <section key={mes} className="flex flex-col gap-2">
          <div className="flex items-center justify-between gap-3">
            <h2 className="text-sm font-medium text-texto-suave">
              Fatura de {comMaiuscula(formatarMes(mes))}
            </h2>
            <Valor
              valor={deCentavos(somarCentavos(itens.map((item) => paraCentavos(item.valor))))}
            />
          </div>

          <ListaDeLancamentos itens={itens} classificavel />
        </section>
      ))}
    </>
  );
}
