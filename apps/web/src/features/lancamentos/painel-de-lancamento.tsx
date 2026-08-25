import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState, type FormEvent } from 'react';
import {
  ROTULO_DA_FORMA_DE_PAGAMENTO,
  type Cartao,
  type Direcao,
  type Lancamento,
} from '@controle/shared';
import { api } from '@/lib/api';
import { hoje, mesAtual } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Campo, Input, Select } from '@/components/ui/campo';
import { Painel } from '@/components/ui/painel';
import { SeletorDeCategoria } from '@/features/categorias/seletor-de-categoria';
import { SeletorDePessoa } from '@/features/pessoas/seletor-de-pessoa';

interface Props {
  aberto: boolean;
  aoFechar: () => void;
  direcao: Direcao;
  /**
   * O título a alterar. Ausente, o painel cria; presente, ele edita.
   *
   * É o mesmo formulário de propósito: os campos de um lançamento são os mesmos na criação
   * e na edição, e manter duas cópias garantiria que uma delas ficasse para trás — um campo
   * novo aparecendo só em quem nasce, e nunca em quem se corrige.
   *
   * Quem edita deve montar o painel com `key={lancamento.id}` para os valores iniciais
   * recarregarem ao trocar de título: os campos são não controlados e `defaultValue` só é
   * lido na montagem.
   */
  lancamento?: Lancamento;
}

/** O `AAAA-MM-DD` que o campo de data espera, a partir do ISO que a API devolve. */
function paraCampoDeData(vencimento: Lancamento['vencimento']): string {
  return String(vencimento).slice(0, 10);
}

/**
 * Lançamento novo: avulso ou recorrente, no mesmo painel.
 *
 * A escolha entre os dois é uma pergunta só — "se repete todo mês?" — porque para quem
 * lança é a mesma tarefa. Separar em duas telas obrigaria a decidir antes de saber o que
 * muda, e o que muda é só o campo de vigência.
 */
export function PainelDeLancamento({ aberto, aoFechar, direcao, lancamento }: Props) {
  const clienteDeQuery = useQueryClient();
  const editando = Boolean(lancamento);
  const [recorrente, setRecorrente] = useState(false);
  const [categoria, setCategoria] = useState<string | null>(lancamento?.categoriaId ?? null);
  // A contraparte já escolhida vem preenchida na edição: o painel é para **corrigir** o
  // título, e abrir com o campo vazio faz parecer que ele não tinha ninguém. Pior, salvar
  // sem tocar nele apagaria o vínculo que existia.
  const [pessoa, setPessoa] = useState<string | null>(lancamento?.contraparteId ?? null);
  const [cartao, setCartao] = useState<string>('');
  const [erro, setErro] = useState<string | null>(null);

  // Só as ativas: amarrar uma assinatura nova a um cartão aposentado projetaria a cobrança
  // numa fatura que ninguém vai conferir.
  const cartoes = useQuery({
    queryKey: ['cartoes'],
    queryFn: () => api.get<Cartao[]>('/cartoes'),
    enabled: recorrente,
  });

  /**
   * Já houve pagamento: o valor vira somente leitura.
   *
   * A API recusa mudar o valor de um título que já teve baixa — o dinheiro se moveu e a
   * conta bate com o que foi liquidado. Travar o campo aqui é para a recusa não chegar como
   * erro depois de a pessoa ter digitado.
   */
  const valorTravado = editando && lancamento!.valorLiquidado !== '0';

  const invalidar = () =>
    Promise.all([
      clienteDeQuery.invalidateQueries({ queryKey: ['lancamentos'] }),
      clienteDeQuery.invalidateQueries({ queryKey: ['orcamento'] }),
      clienteDeQuery.invalidateQueries({ queryKey: ['recorrencias'] }),
      clienteDeQuery.invalidateQueries({ queryKey: ['resumo'] }),
      clienteDeQuery.invalidateQueries({ queryKey: ['contas'] }),
      clienteDeQuery.invalidateQueries({ queryKey: ['avisos'] }),
    ]);

  const salvar = useMutation({
    mutationFn: (dados: Record<string, unknown>) =>
      editando
        ? api.patch(`/lancamentos/${lancamento!.id}`, dados)
        : api.post(recorrente ? '/recorrencias' : '/lancamentos', dados),
    onSuccess: async () => {
      setErro(null);

      if (!editando) {
        setCategoria(null);
        setPessoa(null);
        setCartao('');
      }

      await invalidar();
      aoFechar();
    },
    onError: (falha) => setErro(falha instanceof Error ? falha.message : 'Não foi possível salvar'),
  });

  const aoEnviar = (evento: FormEvent<HTMLFormElement>) => {
    evento.preventDefault();
    const dados = new FormData(evento.currentTarget);
    const observacao = String(dados.get('observacao') ?? '').trim();

    if (editando) {
      salvar.mutate({
        descricao: String(dados.get('descricao')),
        vencimento: String(dados.get('vencimento')),
        formaDePagamento: String(dados.get('formaDePagamento')),
        // A observação vai mesmo vazia: é o único jeito de apagar a que existia.
        observacao,
        ...(valorTravado ? {} : { valor: String(dados.get('valor')) }),
        // A categoria vai sempre, inclusive nula: uma categoria escolhida por engano precisa
        // poder ser tirada, e não só trocada por outra.
        categoriaId: categoria,
        // A pessoa só vai quando há uma: o campo abre preenchido com a atual, então mandá-la
        // de volta é o normal. Nula fica de fora porque a rota não aceita desvincular — e
        // ainda assim o vínculo antigo, se existir, segue de pé.
        ...(pessoa ? { pessoaId: pessoa } : {}),
      });

      return;
    }

    salvar.mutate({
      direcao,
      descricao: String(dados.get('descricao')),
      valor: String(dados.get('valor')),
      formaDePagamento: String(dados.get('formaDePagamento')),
      ...(pessoa ? { pessoaId: pessoa } : {}),
      ...(categoria ? { categoriaId: categoria } : {}),
      ...(observacao ? { observacao } : {}),
      ...(recorrente
        ? {
            diaDoVencimento: Number(dados.get('diaDoVencimento')),
            inicioEm: String(dados.get('inicioEm')),
            ...(String(dados.get('fimEm') ?? '') ? { fimEm: String(dados.get('fimEm')) } : {}),
            ...(cartao ? { cartaoId: cartao } : {}),
          }
        : { vencimento: String(dados.get('vencimento')) }),
    });
  };

  const ehEntrada = direcao === 'RECEIVABLE';

  return (
    <Painel
      aberto={aberto}
      aoFechar={aoFechar}
      titulo={editando ? 'Editar lançamento' : ehEntrada ? 'Nova entrada' : 'Nova saída'}
      descricao={
        editando
          ? lancamento!.descricao
          : ehEntrada
            ? 'Salário, reembolso, venda — o que entra no seu caixa.'
            : 'Aluguel, assinatura, conta — o que sai do seu caixa.'
      }
    >
      <form onSubmit={aoEnviar} className="flex flex-col gap-4">
        <Campo
          rotulo="Categoria"
          auxilio="Opcional. É o que faz o relatório por categoria existir."
        >
          {(id) => (
            <div id={id}>
              <SeletorDeCategoria
                valor={categoria}
                aoMudar={setCategoria}
                rotulo="Categoria"
                direcao={direcao}
              />
            </div>
          )}
        </Campo>

        <Campo rotulo="Descrição">
          {(id) => (
            <Input
              id={id}
              name="descricao"
              placeholder={ehEntrada ? 'Salário' : 'Aluguel'}
              defaultValue={lancamento?.descricao}
              required
              autoFocus
            />
          )}
        </Campo>

        <Campo
          rotulo="Valor"
          auxilio={valorTravado ? 'Não muda mais: o título já recebeu pagamento.' : undefined}
        >
          {(id) => (
            <Input
              id={id}
              name="valor"
              type="number"
              step="0.01"
              min="0.01"
              inputMode="decimal"
              defaultValue={lancamento?.valor}
              disabled={valorTravado}
              required={!valorTravado}
            />
          )}
        </Campo>

        <Campo
          rotulo={ehEntrada ? 'De quem (opcional)' : 'Para quem (opcional)'}
          auxilio={
            // Contraparte só de texto — "Empresa X" — não tem ficha para o seletor mostrar.
            // Dizer quem é evita que ela pareça uma conta sem contraparte nenhuma.
            editando && lancamento!.contraparte && !lancamento!.contraparteId
              ? `Hoje é ${lancamento!.contraparte}, que não está na sua agenda. Escolher alguém aqui passa a conta para essa pessoa.`
              : 'Escolha alguém do seu cadastro, ou cadastre na hora.'
          }
        >
          {(id) => (
            <div id={id}>
              {/* Escolher da agenda, e não digitar um nome solto: o mesmo "Bruno" escrito
                  de três jeitos viraria três contrapartes, e nenhuma delas some no
                  fechamento com o Bruno de verdade. */}
              <SeletorDePessoa
                valor={pessoa}
                aoMudar={setPessoa}
                rotulo={ehEntrada ? 'De quem' : 'Para quem'}
                rotuloVazio="Ninguém"
              />
            </div>
          )}
        </Campo>

        <Campo rotulo="Forma de pagamento">
          {(id) => (
            <Select
              id={id}
              name="formaDePagamento"
              defaultValue={lancamento?.formaDePagamento ?? 'CASH'}
            >
              {Object.entries(ROTULO_DA_FORMA_DE_PAGAMENTO).map(([valor, rotulo]) => (
                <option key={valor} value={valor}>
                  {rotulo}
                </option>
              ))}
            </Select>
          )}
        </Campo>

        <Campo
          rotulo="Observação (opcional)"
          auxilio="O que a descrição não conta: um combinado, um detalhe do acerto."
        >
          {(id) => (
            <textarea
              id={id}
              name="observacao"
              rows={2}
              maxLength={500}
              defaultValue={lancamento?.observacao ?? ''}
              className="w-full rounded-padrao border border-borda bg-superficie px-3 py-2 text-sm text-texto transition-colors placeholder:text-texto-suave hover:border-texto-suave"
            />
          )}
        </Campo>

        {/* Na edição a pergunta não existe: um título já lançado não se transforma em
            recorrência — quem quer isso cria a recorrência e a série passa a gerar os
            próximos meses. */}
        {!editando && (
          <label className="flex min-h-11 cursor-pointer items-center gap-2 rounded-padrao px-1 text-sm text-texto transition-colors hover:bg-superficie-2">
            <input
              type="checkbox"
              checked={recorrente}
              onChange={(evento) => setRecorrente(evento.target.checked)}
              className="h-4 w-4"
            />
            Se repete todo mês
          </label>
        )}

        {recorrente ? (
          <>
            <Campo rotulo="Dia do vencimento" auxilio="Em meses curtos, cai no último dia.">
              {(id) => (
                <Input
                  id={id}
                  name="diaDoVencimento"
                  type="number"
                  min={1}
                  max={31}
                  defaultValue={5}
                  required
                />
              )}
            </Campo>

            <div className="flex gap-3">
              <div className="flex-1">
                <Campo rotulo="A partir de">
                  {(id) => (
                    <Input
                      id={id}
                      name="inicioEm"
                      type="month"
                      defaultValue={mesAtual()}
                      required
                    />
                  )}
                </Campo>
              </div>

              <div className="flex-1">
                <Campo rotulo="Até (opcional)">
                  {(id) => <Input id={id} name="fimEm" type="month" />}
                </Campo>
              </div>
            </div>

            {/* A assinatura de streaming é o caso que este campo resolve: ela não é um título
                à parte, é uma linha da fatura do cartão. Escolhendo o cartão, a cobrança do
                mês já entra no previsto antes de o extrato chegar, e a linha real substitui a
                projeção quando ele chega — sem cobrar duas vezes. */}
            {direcao === 'PAYABLE' && (
              <Campo
                rotulo="Cobrado no cartão (opcional)"
                auxilio="Com cartão, a cobrança entra na fatura daquele mês e já conta no previsto, antes do extrato. Sem cartão, vira um título avulso."
              >
                {(id) => (
                  <Select
                    id={id}
                    value={cartao}
                    onChange={(evento) => setCartao(evento.target.value)}
                  >
                    <option value="">Sem cartão (título avulso)</option>

                    {cartoes.data
                      ?.filter((item) => item.ativo)
                      .map((item) => (
                        <option key={item.id} value={item.id}>
                          {item.nome}
                        </option>
                      ))}
                  </Select>
                )}
              </Campo>
            )}
          </>
        ) : (
          <Campo rotulo="Vencimento">
            {(id) => (
              <Input
                id={id}
                name="vencimento"
                type="date"
                defaultValue={lancamento ? paraCampoDeData(lancamento.vencimento) : hoje()}
                required
              />
            )}
          </Campo>
        )}

        {erro && (
          <p role="alert" className="text-sm text-negativo">
            {erro}
          </p>
        )}

        <Button type="submit" largura="cheia" disabled={salvar.isPending}>
          {salvar.isPending ? 'Salvando…' : editando ? 'Salvar alterações' : 'Salvar'}
        </Button>
      </form>
    </Painel>
  );
}
