import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { FilePdf } from '@phosphor-icons/react';
import { useSearchParams } from 'react-router-dom';
import type { Escopo, ItemDoRelatorio, Pessoa, Relatorio } from '@controle/shared';
import { ROTULO_DA_FORMA_DE_PAGAMENTO } from '@controle/shared';
import { api } from '@/lib/api';
import { useParametroDaUrl } from '@/lib/url';
import { formatarData } from '@/lib/utils';
import { useAutenticacao } from '@/auth/auth-context';
import { Cartao, TituloDaSecao } from '@/components/ui/cartao';
import { Carregando, Erro, Vazio } from '@/components/ui/estados';
import { ListaDeDados, type ColunaDaLista } from '@/components/ui/lista-de-dados';
import { Valor } from '@/components/ui/valor';
import { Button } from '@/components/ui/button';
import { Campo, Input } from '@/components/ui/campo';
import { cn } from '@/lib/utils';

const MODOS: { valor: Escopo; rotulo: string }[] = [
  { valor: 'BOTH', rotulo: 'Ambos' },
  { valor: 'PAYABLE', rotulo: 'A pagar' },
  { valor: 'RECEIVABLE', rotulo: 'A receber' },
];

const FORMATOS = [
  { valor: 'SIMPLIFICADO', rotulo: 'Simplificado' },
  { valor: 'ANALITICO', rotulo: 'Analítico' },
] as const;

const ROTULO_DA_SITUACAO: Record<ItemDoRelatorio['status'], string> = {
  OPEN: 'Em aberto',
  PARTIAL: 'Parcial',
  SETTLED: 'Quitada',
  CANCELLED: 'Cancelada',
};

const ROTULO_DA_ORIGEM: Record<ItemDoRelatorio['origem'], string> = {
  INVOICE: 'Fatura',
  CARD_ENTRY: 'Repasse',
  GROUP_EXPENSE: 'Rateio',
  RECURRENCE: 'Recorrente',
  MANUAL: 'Manual',
};

export function Relatorios() {
  const { usuario } = useAutenticacao();
  const [modoNaUrl, setModo] = useParametroDaUrl('modo', 'BOTH');
  const modo: Escopo = modoNaUrl === 'PAYABLE' || modoNaUrl === 'RECEIVABLE' ? modoNaUrl : 'BOTH';
  const [situacao, setSituacao] = useParametroDaUrl('situacao', 'ABERTAS');
  // Os filtros ficam na URL, como os demais: o link copiado abre o mesmo recorte.
  const [de, setDe] = useParametroDaUrl('de', '');
  const [ate, setAte] = useParametroDaUrl('ate', '');
  const [pessoasNaUrl, setPessoas] = useParametroDaUrl('pessoas', '');
  const escolhidas = pessoasNaUrl ? pessoasNaUrl.split(',') : [];
  const [gerando, setGerando] = useState(false);
  const [formatoNaUrl, setFormato] = useParametroDaUrl('formato', 'SIMPLIFICADO');
  const analitico = formatoNaUrl === 'ANALITICO';
  const [, setBusca] = useSearchParams();

  const pessoas = useQuery({ queryKey: ['pessoas'], queryFn: () => api.get<Pessoa[]>('/pessoas') });
  // Sem a ficha "Eu": o relatório já é seu, e filtrar por você na outra ponta não traz nada.
  const participantes = (pessoas.data ?? []).filter((pessoa) => pessoa.usuarioId !== usuario?.id);

  const consulta = new URLSearchParams({ escopo: modo, situacao });
  if (de) consulta.set('de', de);
  if (ate) consulta.set('ate', ate);
  for (const id of escolhidas) consulta.append('pessoas', id);

  const relatorio = useQuery({
    queryKey: ['relatorio', usuario?.id, consulta.toString()],
    queryFn: () => api.get<Relatorio>(`/relatorios/${usuario!.id}?${consulta}`),
    enabled: Boolean(usuario),
  });

  const alternarPessoa = (id: string) =>
    setPessoas(
      (escolhidas.includes(id) ? escolhidas.filter((x) => x !== id) : [...escolhidas, id]).join(
        ',',
      ),
    );

  const gerarPdf = async () => {
    if (!relatorio.data) return;
    setGerando(true);
    try {
      // Carregado só no toque: a biblioteca de PDF pesa e quase ninguém a usa.
      const { gerarPdfDoRelatorio } = await import('@/features/relatorios/gerar-pdf');
      const nomes = participantes
        .filter((pessoa) => escolhidas.includes(pessoa.id))
        .map((pessoa) => pessoa.nome);
      gerarPdfDoRelatorio(relatorio.data, analitico ? 'ANALITICO' : 'SIMPLIFICADO', [
        `Formato: ${analitico ? 'analítico' : 'simplificado'}`,
        `Modo: ${MODOS.find((item) => item.valor === modo)!.rotulo}${
          situacao === 'TODAS' ? ', incluindo quitadas' : ', só em aberto'
        }`,
        `Período: ${de ? formatarData(de) : 'início'} a ${ate ? formatarData(ate) : 'hoje em diante'}`,
        `Participantes: ${nomes.length ? nomes.join(', ') : 'todos'}`,
      ]);
    } finally {
      setGerando(false);
    }
  };

  const colunasSimplificadas: ColunaDaLista<ItemDoRelatorio>[] = [
    { chave: 'descricao', titulo: 'Descrição', principal: true, render: (item) => item.descricao },
    {
      chave: 'contraparte',
      titulo: 'Com quem',
      // Contraparte nula é a instituição do cartão, não uma pessoa.
      render: (item) => item.contraparte ?? 'Cartão',
    },
    {
      chave: 'origem',
      titulo: 'Origem',
      render: (item) => ROTULO_DA_ORIGEM[item.origem],
      ocultarNoCelular: true,
    },
    { chave: 'vencimento', titulo: 'Vence', render: (item) => formatarData(item.vencimento) },
    {
      chave: 'restante',
      titulo: 'Valor',
      alinharADireita: true,
      render: (item) => <Valor valor={item.restante} />,
    },
  ];

  const colunas = colunasSimplificadas;

  return (
    <>
      <TituloDaSecao
        titulo="Relatórios"
        descricao="Suas contas a pagar e a receber"
        voltar={{ para: '/app/mais', rotulo: 'Mais' }}
      />

      <div className="flex flex-wrap gap-2">
        {/* Os três modos que o README pede, como abas de toque confortável */}
        {MODOS.map((item) => (
          <button
            key={item.valor}
            type="button"
            onClick={() => setModo(item.valor)}
            aria-pressed={modo === item.valor}
            className={cn(
              'min-h-11 rounded-full border px-4 text-sm transition-colors',
              modo === item.valor
                ? 'border-destaque bg-destaque-suave font-medium text-destaque hover:opacity-90'
                : 'border-borda text-texto-suave hover:bg-superficie-2 hover:text-texto',
            )}
          >
            {item.rotulo}
          </button>
        ))}

        <button
          type="button"
          onClick={() => setSituacao(situacao === 'ABERTAS' ? 'TODAS' : 'ABERTAS')}
          aria-pressed={situacao === 'TODAS'}
          className={cn(
            'ml-auto min-h-11 rounded-full border px-4 text-sm transition-colors',
            situacao === 'TODAS'
              ? 'border-destaque bg-destaque-suave font-medium text-destaque hover:opacity-90'
              : 'border-borda text-texto-suave hover:bg-superficie-2 hover:text-texto',
          )}
        >
          Incluir quitadas
        </button>
      </div>

      <div role="group" aria-label="Formato" className="flex gap-2">
        {FORMATOS.map((item) => (
          <button
            key={item.valor}
            type="button"
            onClick={() => setFormato(item.valor)}
            aria-pressed={formatoNaUrl === item.valor}
            className={cn(
              'min-h-11 flex-1 rounded-padrao border px-4 text-sm transition-colors sm:flex-none',
              formatoNaUrl === item.valor
                ? 'border-destaque bg-destaque-suave font-medium text-destaque hover:opacity-90'
                : 'border-borda text-texto-suave hover:bg-superficie-2 hover:text-texto',
            )}
          >
            {item.rotulo}
          </button>
        ))}
      </div>

      {/* Período por vencimento: duas colunas desde o celular, porque cada data é curta. */}
      <div className="grid grid-cols-2 gap-3">
        <Campo rotulo="Vence a partir de">
          {(id) => (
            <Input
              id={id}
              type="date"
              value={de}
              max={ate || undefined}
              onChange={(e) => setDe(e.target.value)}
            />
          )}
        </Campo>
        <Campo rotulo="Até">
          {(id) => (
            <Input
              id={id}
              type="date"
              value={ate}
              min={de || undefined}
              onChange={(e) => setAte(e.target.value)}
            />
          )}
        </Campo>
      </div>

      {participantes.length > 0 && (
        <div className="flex flex-col gap-2">
          <p className="text-sm font-medium text-texto">
            Participantes{' '}
            <span className="font-normal text-texto-suave">
              {escolhidas.length ? `(${escolhidas.length})` : '(todos)'}
            </span>
          </p>
          <div className="flex flex-wrap gap-2">
            {participantes.map((pessoa) => {
              const ativa = escolhidas.includes(pessoa.id);
              return (
                <button
                  key={pessoa.id}
                  type="button"
                  onClick={() => alternarPessoa(pessoa.id)}
                  aria-pressed={ativa}
                  className={cn(
                    'min-h-11 rounded-full border px-4 text-sm transition-colors',
                    ativa
                      ? 'border-destaque bg-destaque-suave font-medium text-destaque hover:opacity-90'
                      : 'border-borda text-texto-suave hover:bg-superficie-2 hover:text-texto',
                  )}
                >
                  {pessoa.nome}
                </button>
              );
            })}
          </div>
        </div>
      )}

      <div className="flex flex-wrap gap-2">
        <Button onClick={gerarPdf} disabled={!relatorio.data || gerando}>
          <FilePdf size={18} aria-hidden />
          {gerando ? 'Gerando…' : 'Gerar PDF'}
        </Button>
        {(de || ate || escolhidas.length > 0) && (
          <Button
            variante="fantasma"
            onClick={() =>
              // Uma troca só na URL: três `set` seguidos se atropelariam e só o último ficava.
              setBusca(
                (atual) => {
                  const parametros = new URLSearchParams(atual);
                  for (const nome of ['de', 'ate', 'pessoas']) parametros.delete(nome);
                  return parametros;
                },
                { replace: true },
              )
            }
          >
            Limpar filtros
          </Button>
        )}
      </div>

      {relatorio.isLoading && <Carregando linhas={4} />}
      {relatorio.isError && (
        <Erro
          mensagem="Não foi possível carregar o relatório"
          aoTentarDeNovo={() => relatorio.refetch()}
        />
      )}

      {relatorio.data && (
        <>
          {relatorio.data.aPagar && (
            <Bloco
              titulo="A pagar"
              total={relatorio.data.aPagar.total}
              tom="negativo"
              itens={relatorio.data.aPagar.itens}
              colunas={colunas}
              analitico={analitico}
            />
          )}

          {relatorio.data.aReceber && (
            <Bloco
              titulo="A receber"
              total={relatorio.data.aReceber.total}
              tom="positivo"
              itens={relatorio.data.aReceber.itens}
              colunas={colunas}
              analitico={analitico}
            />
          )}

          <Totais relatorio={relatorio.data} />
        </>
      )}
    </>
  );
}

function Bloco({
  titulo,
  total,
  tom,
  itens,
  colunas,
  analitico,
}: {
  titulo: string;
  total: string;
  tom: 'positivo' | 'negativo';
  itens: ItemDoRelatorio[];
  colunas: ColunaDaLista<ItemDoRelatorio>[];
  analitico: boolean;
}) {
  return (
    <section className="flex flex-col gap-3">
      <div className="flex items-center justify-between gap-3">
        <h2 className="text-base font-semibold text-texto">{titulo}</h2>
        <Valor valor={total} tom={tom} />
      </div>

      {itens.length === 0 ? (
        <Vazio titulo="Nada por aqui" descricao="Não há nada neste filtro." />
      ) : analitico ? (
        <div className="flex flex-col gap-2">
          {itens.map((item) => (
            <ItemAnalitico key={item.id} item={item} />
          ))}
        </div>
      ) : (
        <ListaDeDados itens={itens} colunas={colunas} chaveDoItem={(item) => item.id} />
      )}
    </section>
  );
}

/** Os totalizadores, no fim do relatório, como num extrato. */
function Totais({ relatorio }: { relatorio: Relatorio }) {
  const linhas = [
    relatorio.aPagar && {
      rotulo: `A pagar · ${relatorio.aPagar.quantidade} ${relatorio.aPagar.quantidade === 1 ? 'conta' : 'contas'}`,
      valor: relatorio.aPagar.total,
      tom: 'negativo' as const,
    },
    relatorio.aReceber && {
      rotulo: `A receber · ${relatorio.aReceber.quantidade} ${relatorio.aReceber.quantidade === 1 ? 'conta' : 'contas'}`,
      valor: relatorio.aReceber.total,
      tom: 'positivo' as const,
    },
  ].filter(Boolean) as { rotulo: string; valor: string; tom: 'positivo' | 'negativo' }[];

  return (
    <Cartao className="flex flex-col gap-3 p-5">
      <h2 className="text-base font-semibold text-texto">Totais</h2>
      {linhas.map((linha) => (
        <div key={linha.rotulo} className="flex items-center justify-between gap-3 text-sm">
          <span className="text-texto-suave">{linha.rotulo}</span>
          <Valor valor={linha.valor} tom={linha.tom} />
        </div>
      ))}
      {/* O saldo só existe quando os dois lados foram consultados */}
      {relatorio.saldo !== null && (
        <div className="flex items-center justify-between gap-3 border-t border-borda pt-3">
          <span className="font-medium text-texto">Saldo final</span>
          <Valor valor={relatorio.saldo} tom="automatico" tamanho="grande" />
        </div>
      )}
    </Cartao>
  );
}

/**
 * Uma conta do relatório analítico, como cartão.
 *
 * Cartão, e não tabela: onze colunas não cabem nem no desktop — a tabela cortava a descrição
 * e quebrava cada nome e cada "Cartão de crédito" em três linhas. Aqui a descrição e o valor
 * ficam no topo, e os detalhes numa grade que se rearranja com a largura.
 */
function ItemAnalitico({ item }: { item: ItemDoRelatorio }) {
  const detalhes: [string, React.ReactNode][] = [
    ['Com quem', item.contraparte ?? 'Cartão'],
    ['Categoria', item.categoria ?? '—'],
    ['Forma', ROTULO_DA_FORMA_DE_PAGAMENTO[item.formaDePagamento]],
    ['Origem', ROTULO_DA_ORIGEM[item.origem]],
    ['Vence', formatarData(item.vencimento)],
    ['Situação', ROTULO_DA_SITUACAO[item.status]],
    ['Baixa', item.dataDaBaixa ? formatarData(item.dataDaBaixa) : '—'],
    ['Pago', <Valor key="pago" valor={item.valorLiquidado} />],
    ['Falta', <Valor key="falta" valor={item.restante} />],
  ];

  return (
    <Cartao className="flex flex-col gap-3 p-4">
      <div className="flex items-start justify-between gap-3">
        <div className="flex min-w-0 flex-col gap-0.5">
          <span className="font-medium text-texto wrap-anywhere">{item.descricao}</span>
          {item.observacao && (
            <span className="text-xs text-texto-suave wrap-anywhere">{item.observacao}</span>
          )}
        </div>
        <Valor valor={item.valor} />
      </div>
      <dl className="grid grid-cols-2 gap-x-4 gap-y-2 text-sm sm:grid-cols-3 lg:grid-cols-5">
        {detalhes.map(([rotulo, valor]) => (
          <div key={rotulo} className="flex min-w-0 flex-col gap-0.5">
            <dt className="text-xs text-texto-suave">{rotulo}</dt>
            <dd className="text-texto wrap-anywhere">{valor}</dd>
          </div>
        ))}
      </dl>
    </Cartao>
  );
}
