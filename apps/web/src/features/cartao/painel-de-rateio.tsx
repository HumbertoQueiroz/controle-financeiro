import { useMemo, useState, type ReactNode } from 'react';
import type { Pessoa, RatearLancamento } from '@controle/shared';
import { deCentavos, formatarValor, paraCentavos, somarCentavos } from '@controle/shared';
import { cn } from '@/lib/utils';
import { paraValorCanonico } from '@/lib/valor';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/campo';
import { Painel } from '@/components/ui/painel';
import { PontoDeCor } from '@/components/ui/ponto-de-cor';

type Modo = 'IGUAL' | 'VALORES';

/**
 * O mínimo que o painel precisa da compra a ratear.
 *
 * Não é `LancamentoDaFatura` inteiro de propósito: a classificação da importação rateia
 * uma linha que **ainda não existe** no banco (sem id de verdade, sem cotas gravadas), e
 * exigir o tipo cheio obrigaria a fingir campos que não fazem sentido antes de a linha ser
 * gravada.
 */
export interface CompraARatear {
  id: string;
  descricao: string;
  apelido?: string | null;
  valor: string;
  /** Ausente é o caso da classificação: a linha não existe, não há cota gravada nenhuma. */
  cotas?: { pessoaId: string }[];
}

/**
 * Rateia uma compra da fatura entre pessoas.
 *
 * Dois modos, porque são duas situações diferentes. **Dividir igual** é o caso comum — a
 * pizza entre quatro — e a conta que vale é feita no servidor, com a mesma regra de centavo
 * do rateio de grupo. **Digitar valores** é quando as partes não são iguais, e aí só quem
 * esteve lá sabe quanto é de cada um.
 *
 * A sua parte nunca é uma cota: ninguém deve a si mesmo. No modo igual você entra na
 * contagem para o valor de cada um sair certo, e o que sobra continua seu.
 */
export function PainelDeRateio({
  lancamento,
  pessoas,
  propria,
  erro,
  salvando,
  aoFechar,
  aoSalvar,
}: {
  lancamento: CompraARatear | null;
  pessoas: Pessoa[];
  /**
   * A ficha do próprio dono, para ele aparecer na lista junto dos outros.
   *
   * Vem separada porque `pessoas` são as contrapartes — quem pode receber cota. O dono
   * entra na **contagem** da divisão e nunca vira cota, então misturá-lo na mesma lista
   * faria a validação de cotas tratá-lo como cobrança.
   */
  propria: Pessoa | null;
  erro: string | null;
  salvando: boolean;
  aoFechar: () => void;
  aoSalvar: (corpo: RatearLancamento) => void;
}) {
  const [modo, setModo] = useState<Modo>('IGUAL');
  const [escolhidas, setEscolhidas] = useState<string[]>([]);
  const [incluirVoce, setIncluirVoce] = useState(true);
  const [valores, setValores] = useState<Record<string, string>>({});

  const total = paraCentavos(lancamento?.valor ?? '0');

  const previa = useMemo(() => {
    if (modo === 'VALORES') {
      return escolhidas.map((pessoaId) => ({
        pessoaId,
        // O texto fica como a pessoa escreve (`1.000,50`) até ela sair do campo.
        valor: paraCentavos(paraValorCanonico(valores[pessoaId] ?? '') ?? '0'),
      }));
    }

    const partes = escolhidas.length + (incluirVoce ? 1 : 0);

    if (partes === 0) return [];

    // A mesma divisão do servidor, só para a pessoa ver antes de confirmar. Quem decide é o
    // servidor: duas contas em lugares diferentes divergem no primeiro centavo de sobra.
    const base = Math.trunc(total / partes);
    const resto = total - base * partes;

    return escolhidas.map((pessoaId, indice) => ({
      pessoaId,
      valor: indice < resto ? base + 1 : base,
    }));
  }, [modo, escolhidas, incluirVoce, valores, total]);

  const somaDasCotas = somarCentavos(previa.map((cota) => cota.valor));
  const suaParte = total - somaDasCotas;
  const excede = somaDasCotas > total;

  // Uma pessoa só ficando com a compra inteira não é divisão: é repasse. "Ratear" para isso
  // fazia parecer que a conta estava sendo dividida quando ela passou toda para o outro.
  const repasse = escolhidas.length === 1 && total > 0 && somaDasCotas === total;
  const nomeDoRepasse = repasse
    ? pessoas.find((pessoa) => pessoa.id === escolhidas[0])?.nome
    : null;

  const alternar = (pessoaId: string) =>
    setEscolhidas((atual) =>
      atual.includes(pessoaId) ? atual.filter((id) => id !== pessoaId) : [...atual, pessoaId],
    );

  const salvar = () => {
    if (modo === 'IGUAL') {
      aoSalvar({ modo: 'IGUAL', pessoaIds: escolhidas, incluirVoce });
      return;
    }

    aoSalvar({
      modo: 'VALORES',
      cotas: previa
        .filter((cota) => cota.valor > 0)
        .map((cota) => ({ pessoaId: cota.pessoaId, valor: deCentavos(cota.valor) })),
    });
  };

  return (
    <Painel
      aberto={lancamento !== null}
      aoFechar={aoFechar}
      titulo={repasse ? 'Repassar a compra' : 'Ratear a compra'}
      descricao={
        lancamento
          ? `${lancamento.apelido ?? lancamento.descricao} — ${formatarValor(lancamento.valor)}`
          : undefined
      }
    >
      {/* A chave remonta o formulário ao trocar de lançamento: sem ela, as pessoas marcadas
          na compra anterior apareceriam marcadas na seguinte. */}
      <div key={lancamento?.id ?? 'nenhum'} className="flex flex-col gap-4">
        <div className="flex gap-2">
          {(
            [
              ['IGUAL', 'Dividir igualmente'],
              ['VALORES', 'Valores Diferentes'],
            ] as const
          ).map(([valor, rotulo]) => (
            <Button
              key={valor}
              variante={modo === valor ? 'primaria' : 'secundaria'}
              tamanho="pequeno"
              onClick={() => setModo(valor)}
            >
              {rotulo}
            </Button>
          ))}
        </div>

        <div className="flex flex-col gap-2">
          <p className="text-sm font-medium text-texto">Quem divide</p>

          {pessoas.length === 0 && (
            <p className="text-sm text-texto-suave">
              Cadastre as pessoas que dividem contas com você para poder ratear.
            </p>
          )}

          <ul className="flex flex-col gap-2">
            {/*
             * O dono entra na mesma lista dos outros, e não num checkbox à parte.
             *
             * "Você entra na divisão" acima de "Quem divide" fazia duas perguntas para a
             * mesma decisão — quem divide isto? A resposta é uma lista de gente, e o dono é
             * um dos nomes dela.
             *
             * No modo de valores ele não é clicável: a parte dele é o que sobra depois das
             * cotas, e não um valor que se digita. Digitá-la abriria a porta para as cotas
             * mais a sua parte somarem diferente da compra.
             */}
            {propria && (
              <LinhaDeQuemDivide
                nome={propria.nome}
                cor={propria.cor}
                selecionada={modo === 'VALORES' ? suaParte > 0 : incluirVoce}
                clicavel={modo === 'IGUAL'}
                aoAlternar={() => setIncluirVoce((atual) => !atual)}
                valor={deCentavos(Math.max(suaParte, 0))}
                mostrarValor={modo === 'VALORES' || incluirVoce}
              />
            )}

            {pessoas.map((pessoa) => {
              const marcada = escolhidas.includes(pessoa.id);
              const cota = previa.find((item) => item.pessoaId === pessoa.id);

              return (
                <LinhaDeQuemDivide
                  key={pessoa.id}
                  nome={pessoa.nome}
                  cor={pessoa.cor}
                  selecionada={marcada}
                  clicavel
                  aoAlternar={() => alternar(pessoa.id)}
                  valor={deCentavos(cota?.valor ?? 0)}
                  mostrarValor={marcada && modo === 'IGUAL'}
                  campo={
                    marcada && modo === 'VALORES' ? (
                      <Input
                        type="number"
                        step="0.01"
                        min="0.01"
                        inputMode="decimal"
                        aria-label={`Valor de ${pessoa.nome}`}
                        value={valores[pessoa.id] ?? ''}
                        onChange={(evento) =>
                          setValores((atual) => ({ ...atual, [pessoa.id]: evento.target.value }))
                        }
                        className="w-28 shrink-0"
                      />
                    ) : undefined
                  }
                />
              );
            })}
          </ul>
        </div>

        <div className="flex flex-col gap-1 rounded-padrao border border-borda bg-superficie-2 p-3">
          <LinhaDoResumo rotulo="Soma das cotas" valor={deCentavos(somaDasCotas)} />
          {/* A sua parte é o que sobra, e aparece sempre: sem ela, um rateio de R$ 30 entre
              três mostra duas cotas de R$ 10 e some com os R$ 10 que continuam seus. */}
          <LinhaDoResumo rotulo="Sua parte" valor={deCentavos(Math.max(suaParte, 0))} />
        </div>

        {excede && (
          <p role="alert" className="text-sm text-negativo">
            As cotas somam mais que a compra. Não dá para cobrar dos outros mais do que você gastou.
          </p>
        )}

        {erro && (
          <p role="alert" className="text-sm text-negativo">
            {erro}
          </p>
        )}

        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <Button variante="secundaria" onClick={aoFechar}>
            Cancelar
          </Button>

          {/* Desfazer é o mesmo caminho com a lista vazia: um botão à parte precisaria de
              outra rota e outra confirmação para dizer a mesma coisa. */}
          {(lancamento?.cotas?.length ?? 0) > 0 && (
            <Button
              variante="destrutiva"
              onClick={() => aoSalvar({ modo: 'IGUAL', pessoaIds: [], incluirVoce: true })}
              disabled={salvando}
            >
              Desfazer rateio
            </Button>
          )}

          <Button onClick={salvar} disabled={salvando || excede || escolhidas.length === 0}>
            {salvando
              ? 'Salvando…'
              : repasse
                ? `Repassar${nomeDoRepasse ? ` para ${nomeDoRepasse}` : ''}`
                : 'Ratear'}
          </Button>
        </div>
      </div>
    </Painel>
  );
}

/**
 * Um nome da lista de quem divide, selecionável pela linha inteira.
 *
 * A linha toda é o alvo, e não um checkbox de 16px ao lado dela: no celular a caixinha é
 * alvo de toque ruim, e o estado já se lê pela borda e pelo fundo destacados — que é
 * informação redundante de propósito, porque cor sozinha não serve a quem não a distingue.
 */
function LinhaDeQuemDivide({
  nome,
  cor,
  selecionada,
  clicavel,
  aoAlternar,
  valor,
  mostrarValor,
  campo,
}: {
  nome: string;
  cor: string | null;
  selecionada: boolean;
  clicavel: boolean;
  aoAlternar: () => void;
  valor: string;
  mostrarValor: boolean;
  campo?: ReactNode;
}) {
  const molduraDaLinha = cn(
    'flex min-h-11 items-center gap-3 rounded-padrao border transition-colors',
    selecionada ? 'border-destaque bg-destaque-suave' : 'border-borda',
  );

  const nomeEValor = (
    <>
      <PontoDeCor cor={cor} />
      <span className="min-w-0 flex-1 truncate text-left text-sm text-texto">{nome}</span>

      {mostrarValor && (
        <span className="shrink-0 text-sm tabular-nums text-texto">{formatarValor(valor)}</span>
      )}
    </>
  );

  /*
   * Com campo de valor a linha é uma moldura com dois filhos; sem campo, ela **é** o botão.
   *
   * Sem essa distinção, o botão ficava no `flex-1` do nome e o valor à direita ficava fora
   * dele: a metade direita da linha, justamente onde o dedo cai ao ler o número, não
   * respondia ao toque. O padding vai para o botão para que a borda também seja alvo.
   *
   * Nada de link esticado com `position: absolute` por cima da linha: além de contrariar a
   * diretriz de layout do projeto, ele engole o clique no campo de valor do outro modo.
   */
  if (campo) {
    return (
      <li className={cn(molduraDaLinha, 'px-3 py-2')}>
        {clicavel ? (
          <button
            type="button"
            role="checkbox"
            aria-checked={selecionada}
            onClick={aoAlternar}
            className="flex min-w-0 flex-1 items-center gap-3"
          >
            <PontoDeCor cor={cor} />
            <span className="truncate text-left text-sm text-texto">{nome}</span>
          </button>
        ) : (
          <span className="flex min-w-0 flex-1 items-center gap-3">
            <PontoDeCor cor={cor} />
            <span className="truncate text-sm text-texto">{nome}</span>
          </span>
        )}

        {campo}
      </li>
    );
  }

  if (!clicavel) {
    return <li className={cn(molduraDaLinha, 'px-3 py-2')}>{nomeEValor}</li>;
  }

  return (
    <li className={molduraDaLinha}>
      <button
        type="button"
        role="checkbox"
        aria-checked={selecionada}
        onClick={aoAlternar}
        className="flex min-h-11 w-full items-center gap-3 px-3 py-2"
      >
        {nomeEValor}
      </button>
    </li>
  );
}

function LinhaDoResumo({ rotulo, valor }: { rotulo: string; valor: string }) {
  return (
    <div className="flex items-center justify-between gap-3">
      <span className="text-sm text-texto-suave">{rotulo}</span>
      <span className="text-sm font-medium tabular-nums text-texto">{formatarValor(valor)}</span>
    </div>
  );
}
