import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useRef, useState, type FormEvent } from 'react';
import {
  criarSolicitacaoSchema,
  ROTULO_DA_FORMA_DE_PAGAMENTO,
  type Cartao,
  type Direcao,
  type Lancamento,
} from '@controle/shared';
import { api } from '@/lib/api';
import {
  erroDaFalha,
  erroDoCampo,
  erroGeral,
  recusaDoSchema,
  useEnvioUnico,
  type ErroDeFormulario,
} from '@/lib/erros';
import { hoje, mesAtual } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Campo, Input, Select } from '@/components/ui/campo';
import { Painel } from '@/components/ui/painel';
import { SeletorDeCategoria } from '@/features/categorias/seletor-de-categoria';
import { SeletorDePessoa } from '@/features/pessoas/seletor-de-pessoa';
import { usePapel } from '@/features/espaco/use-espaco';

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
  /**
   * Abre a edição como **pedido** de alteração. Ausente, vale o papel: o colaborador pede.
   * Quem edita também pede quando o lançamento é só de leitura para ele (visão liberada).
   */
  pedido?: boolean;
}

/** O `AAAA-MM-DD` que o campo de data espera, a partir do ISO que a API devolve. */
function paraCampoDeData(vencimento: Lancamento['vencimento']): string {
  return String(vencimento).slice(0, 10);
}

/** Classe dos `textarea`: 16px no celular, pelo mesmo motivo de `baseDoControle`. */
export const CLASSE_DA_AREA_DE_TEXTO =
  'w-full rounded-padrao border border-borda bg-superficie px-3 py-2 text-base text-texto transition-colors placeholder:text-texto-suave hover:border-texto-suave md:text-sm';

/** Os campos que o formulário mostra, pelo nome do `input`. */
const CAMPOS_DO_FORMULARIO = [
  'mensagem',
  'descricao',
  'valor',
  'formaDePagamento',
  'observacao',
  'vencimento',
];

/**
 * O nome do campo do formulário a que um caminho de erro da API se refere.
 *
 * No pedido de alteração os campos vão dentro de `alteracoes` — `alteracoes.valor` é o campo
 * `valor` da tela.
 */
function campoDoFormulario(erro: ErroDeFormulario): ErroDeFormulario {
  const campo = erro.campo?.replace(/^alteracoes\./, '');

  return { ...erro, campo };
}

/**
 * Lançamento novo: avulso ou recorrente, no mesmo painel.
 *
 * A escolha entre os dois é uma pergunta só — "se repete todo mês?" — porque para quem
 * lança é a mesma tarefa. Separar em duas telas obrigaria a decidir antes de saber o que
 * muda, e o que muda é só o campo de vigência.
 */
export function PainelDeLancamento({ aberto, aoFechar, direcao, lancamento, pedido }: Props) {
  const clienteDeQuery = useQueryClient();
  const editando = Boolean(lancamento);
  /**
   * Colaborador não edita: o mesmo formulário vira um **pedido** de alteração, que quem está
   * no lançamento aprova. Reaproveitar o formulário é o que deixa o pedido dizer
   * exatamente o que mudar, em vez de um texto livre que alguém teria de interpretar.
   */
  const { podePedirAlteracao } = usePapel();
  const pedindo = editando && (pedido ?? podePedirAlteracao);
  const [recorrente, setRecorrente] = useState(false);
  const [categoria, setCategoria] = useState<string | null>(lancamento?.categoriaId ?? null);
  // A contraparte já escolhida vem preenchida na edição: o painel é para **corrigir** o
  // título, e abrir com o campo vazio faz parecer que ele não tinha ninguém. Pior, salvar
  // sem tocar nele apagaria o vínculo que existia.
  const [pessoa, setPessoa] = useState<string | null>(lancamento?.contraparteId ?? null);
  const [cartao, setCartao] = useState<string>('');
  const [erro, setErro] = useState<ErroDeFormulario | null>(null);
  const formulario = useRef<HTMLFormElement>(null);
  const enviarUmaVez = useEnvioUnico();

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
      pedindo
        ? api.post('/solicitacoes', dados)
        : editando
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
      await clienteDeQuery.invalidateQueries({ queryKey: ['solicitacoes'] });
      aoFechar();
    },
    onError: (falha) => {
      const novo = campoDoFormulario(erroDaFalha(falha, 'Não foi possível salvar'));
      setErro(novo);

      // Leva a pessoa ao campo recusado: no celular o painel rola, e um aviso junto de um
      // campo fora da tela é tão invisível quanto um aviso nenhum.
      if (novo.campo && CAMPOS_DO_FORMULARIO.includes(novo.campo)) {
        const campo = formulario.current?.elements.namedItem(novo.campo);
        if (campo instanceof HTMLElement) campo.focus();
      }
    },
  });

  const enviar = (dados: Record<string, unknown>) => enviarUmaVez(() => salvar.mutateAsync(dados));

  const aoEnviar = (evento: FormEvent<HTMLFormElement>) => {
    evento.preventDefault();
    const dados = new FormData(evento.currentTarget);
    const observacao = String(dados.get('observacao') ?? '').trim();

    if (pedindo) {
      // O `required` do navegador aceita só espaços; a API apara e recusa. Conferir com a
      // mesma regra aqui deixa o aviso junto do campo, sem ida ao servidor.
      const mensagem = String(dados.get('mensagem') ?? '');
      const recusa = recusaDoSchema(criarSolicitacaoSchema.shape.mensagem, mensagem);

      if (recusa) {
        setErro({ mensagem: recusa, campo: 'mensagem' });
        const campo = evento.currentTarget.elements.namedItem('mensagem');
        if (campo instanceof HTMLElement) campo.focus();

        return;
      }

      // Só o que mudou vai no pedido: quem decide precisa ver a diferença, não o formulário
      // inteiro repetido.
      const original = lancamento!;
      const alteracoes: Record<string, unknown> = {};
      const descricao = String(dados.get('descricao'));
      const vencimento = String(dados.get('vencimento'));
      const formaDePagamento = String(dados.get('formaDePagamento'));

      if (descricao !== original.descricao) alteracoes.descricao = descricao;
      if (vencimento !== paraCampoDeData(original.vencimento)) alteracoes.vencimento = vencimento;
      if (formaDePagamento !== original.formaDePagamento)
        alteracoes.formaDePagamento = formaDePagamento;
      if (observacao !== (original.observacao ?? '')) alteracoes.observacao = observacao;
      if (!valorTravado && String(dados.get('valor')) !== original.valor) {
        alteracoes.valor = String(dados.get('valor'));
      }
      if (categoria !== original.categoriaId) alteracoes.categoriaId = categoria;
      if (pessoa && pessoa !== original.contraparteId) alteracoes.pessoaId = pessoa;

      if (Object.keys(alteracoes).length === 0) {
        setErro({ mensagem: 'Mude ao menos um campo para pedir a alteração.' });

        return;
      }

      enviar({
        lancamentoId: original.id,
        mensagem: mensagem.trim(),
        alteracoes,
      });

      return;
    }

    if (editando) {
      enviar({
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

    enviar({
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
      titulo={
        pedindo
          ? 'Pedir alteração'
          : editando
            ? 'Editar lançamento'
            : ehEntrada
              ? 'Nova entrada'
              : 'Nova saída'
      }
      descricao={
        editando
          ? lancamento!.descricao
          : ehEntrada
            ? 'Salário, reembolso, venda — o que entra no seu caixa.'
            : 'Aluguel, assinatura, conta — o que sai do seu caixa.'
      }
    >
      <form ref={formulario} onSubmit={aoEnviar} className="flex flex-col gap-4">
        {pedindo && (
          <Campo
            rotulo="O que está errado"
            auxilio="Corrija os campos abaixo. Quem está no lançamento aprova ou recusa."
            erro={erroDoCampo(erro, 'mensagem')}
          >
            {(id) => (
              <textarea
                id={id}
                name="mensagem"
                rows={2}
                minLength={3}
                maxLength={500}
                required
                placeholder="Não fui eu, foi…"
                aria-invalid={erroDoCampo(erro, 'mensagem') ? true : undefined}
                onInput={() => {
                  if (erro?.campo === 'mensagem') setErro(null);
                }}
                className={CLASSE_DA_AREA_DE_TEXTO}
              />
            )}
          </Campo>
        )}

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

        <Campo rotulo="Descrição" erro={erroDoCampo(erro, 'descricao')}>
          {(id) => (
            <Input
              id={id}
              name="descricao"
              placeholder={ehEntrada ? 'Salário' : 'Aluguel'}
              defaultValue={lancamento?.descricao}
              maxLength={120}
              required
              autoFocus
            />
          )}
        </Campo>

        <Campo
          rotulo="Valor"
          auxilio={valorTravado ? 'Não muda mais: o título já recebeu pagamento.' : undefined}
          erro={erroDoCampo(erro, 'valor')}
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

        <Campo rotulo="Forma de pagamento" erro={erroDoCampo(erro, 'formaDePagamento')}>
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
          erro={erroDoCampo(erro, 'observacao')}
        >
          {(id) => (
            <textarea
              id={id}
              name="observacao"
              rows={2}
              maxLength={500}
              defaultValue={lancamento?.observacao ?? ''}
              className={CLASSE_DA_AREA_DE_TEXTO}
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
          <Campo rotulo="Vencimento" erro={erroDoCampo(erro, 'vencimento')}>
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

        {erroGeral(erro, ...CAMPOS_DO_FORMULARIO) && (
          <p role="alert" className="text-sm text-negativo">
            {erroGeral(erro, ...CAMPOS_DO_FORMULARIO)}
          </p>
        )}

        <Button type="submit" largura="cheia" disabled={salvar.isPending}>
          {salvar.isPending
            ? 'Salvando…'
            : pedindo
              ? 'Enviar pedido'
              : editando
                ? 'Salvar alterações'
                : 'Salvar'}
        </Button>
      </form>
    </Painel>
  );
}
