import { useQuery } from '@tanstack/react-query';
import { SortAscending, SortDescending } from '@phosphor-icons/react';
import { useParams } from 'react-router-dom';
import type { CartaoQueUso, Lancamento } from '@controle/shared';
import { deCentavos, paraCentavos, somarCentavos } from '@controle/shared';
import { api } from '@/lib/api';
import { useParametroDaUrl } from '@/lib/url';
import { deslocarMes, formatarData, formatarMes } from '@/lib/utils';
import { Cartao, TituloDaSecao } from '@/components/ui/cartao';
import { Carregando, Erro, Vazio } from '@/components/ui/estados';
import { SeletorDeMes } from '@/components/seletor-de-mes';
import { Valor } from '@/components/ui/valor';
import { Button } from '@/components/ui/button';
import { ListaDeLancamentos } from '@/features/lancamentos/lista-de-lancamentos';
import { useMesInicial } from '@/features/configuracoes/mes-inicial';

/** O mês em que a compra vence: o mesmo corte de contas a pagar. */
function mesDoVencimento(item: Lancamento): string {
  return String(item.vencimento).slice(0, 7);
}

/** Pela data da compra; o id desempata para a ordem não pular entre recargas. */
function porDataDaCompra(ordem: string) {
  const sinal = ordem === 'crescente' ? 1 : -1;

  return (a: Lancamento, b: Lancamento) =>
    sinal * (new Date(a.dataDoLancamento).getTime() - new Date(b.dataDoLancamento).getTime()) ||
    a.id.localeCompare(b.id);
}

function somaDoRestante(itens: Lancamento[]): string {
  return deCentavos(somarCentavos(itens.map((item) => paraCentavos(item.restante))));
}

/**
 * O cartão de outro membro da casa, visto por quem usa: só as suas compras, mês a mês.
 *
 * Igual ao cartão de quem é titular: abre no mês de trabalho e o número grande é o que você
 * deve **neste mês**. Embaixo, menores, o que vem nos meses seguintes e o total em aberto.
 * Trocar o mês troca o número e a lista.
 *
 * Cada compra vem como lançamento seu — a cota é dívida sua —, com categoria, pagamentos,
 * baixa e o "Não fui eu". As compras dos outros não chegam: a API filtra pela sua ficha.
 */
export function CartaoQueUsoPagina() {
  const { id = '' } = useParams();
  // O mês em que a tela abre segue Configurações → Datas.
  const mesInicial = useMesInicial();
  const [mes, setMes] = useParametroDaUrl('mes', mesInicial);
  // Mais recente primeiro, como o extrato do banco. Fica na URL para sobreviver à recarga.
  const [ordem, setOrdem] = useParametroDaUrl('ordem', 'decrescente');

  const cartoes = useQuery({
    queryKey: ['cartoes', 'que-uso'],
    queryFn: () => api.get<CartaoQueUso[]>('/cartoes/que-uso'),
  });

  const compras = useQuery({
    queryKey: ['lancamentos', 'cartao-que-uso', id],
    queryFn: () => api.get<Lancamento[]>(`/cartoes/que-uso/${id}/compras`),
  });

  const cartao = cartoes.data?.find((item) => item.id === id);
  const todas = compras.data ?? [];
  const emAberto = todas.filter((item) => item.status !== 'SETTLED');
  const doMes = todas.filter((item) => mesDoVencimento(item) === mes).sort(porDataDaCompra(ordem));
  const proximos = emAberto.filter((item) => mesDoVencimento(item) > mes);

  return (
    <>
      <TituloDaSecao
        titulo={cartao ? `${cartao.nome} de ${cartao.titular}` : 'Cartão'}
        descricao="Só as suas compras neste cartão."
        voltar={{ para: '/app/cartoes', rotulo: 'Cartões' }}
      />

      <SeletorDeMes
        mes={mes}
        aoVoltar={() => setMes(deslocarMes(mes, -1))}
        aoAvancar={() => setMes(deslocarMes(mes, 1))}
      />

      {compras.data && (
        <Cartao className="flex flex-col gap-1 p-4">
          <span className="text-sm text-texto-suave">Você deve em {formatarMes(mes)}</span>
          <Valor valor={somaDoRestante(doMes)} tamanho="grande" />
          <p className="flex flex-wrap items-center gap-x-1 text-sm text-texto-suave">
            Próximos meses: <Valor valor={somaDoRestante(proximos)} />
          </p>
          <p className="flex flex-wrap items-center gap-x-1 text-xs text-texto-suave">
            Total em aberto: <Valor valor={somaDoRestante(emAberto)} className="text-xs" />
          </p>
          {cartao?.vencimento && (
            <p className="text-xs text-texto-suave">
              Próximo vencimento: {formatarData(cartao.vencimento)}
            </p>
          )}
          {cartao && cartao.disponivel !== null && (
            <p className="flex flex-wrap items-center gap-x-1 text-xs text-texto-suave">
              Limite disponível do cartão: <Valor valor={cartao.disponivel} className="text-xs" />
            </p>
          )}
        </Cartao>
      )}

      {compras.isLoading && <Carregando linhas={3} />}
      {compras.isError && (
        <Erro mensagem="Não foi possível carregar" aoTentarDeNovo={() => compras.refetch()} />
      )}
      {compras.data && doMes.length === 0 && (
        <Vazio
          titulo={`Nenhuma compra sua em ${formatarMes(mes)}`}
          descricao="Use as setas para ver os outros meses."
        />
      )}

      {doMes.length > 1 && (
        <div className="flex justify-end">
          <Button
            variante="fantasma"
            tamanho="pequeno"
            onClick={() => setOrdem(ordem === 'crescente' ? 'decrescente' : 'crescente')}
          >
            {ordem === 'crescente' ? (
              <SortAscending size={18} aria-hidden />
            ) : (
              <SortDescending size={18} aria-hidden />
            )}
            {ordem === 'crescente' ? 'Mais antigas primeiro' : 'Mais recentes primeiro'}
          </Button>
        </div>
      )}

      {doMes.length > 0 && <ListaDeLancamentos itens={doMes} classificavel />}
    </>
  );
}
