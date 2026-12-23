import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import type { Categoria, Direcao } from '@controle/shared';
import { api } from '@/lib/api';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/campo';
import { Combobox, type OpcaoDoCombobox } from '@/components/ui/combobox';
import { SeletorDeCor } from '@/components/ui/seletor-de-cor';
import { usePapel } from '@/features/espaco/use-espaco';

/**
 * Escolhe a categoria do lançamento, com cadastro na hora.
 *
 * Pelo mesmo motivo do responsável: a categoria que falta aparece **durante** a
 * classificação. Descobrir no meio da fatura que não existe "Farmácia" e ter de sair da
 * tela para criá-la faria perder tudo que já havia sido classificado.
 */
export function SeletorDeCategoria({
  valor,
  aoMudar,
  rotulo,
  direcao = 'PAYABLE',
}: {
  valor: string | null;
  aoMudar: (categoriaId: string | null) => void;
  rotulo: string;
  /** De que lado o lançamento está, para não oferecer categoria do lado oposto. */
  direcao?: Direcao;
}) {
  const clienteDeQuery = useQueryClient();
  // Cadastrar categoria é escrita: colaborador e leitor levariam 403 ao salvar.
  const { podeEditar } = usePapel();
  const [cadastrando, setCadastrando] = useState(false);
  const [nome, setNome] = useState('');
  const [cor, setCor] = useState('');
  // A paleta fica atrás de um botão: aberta de cara, com o teclado do celular aberto ela
  // empurrava o "Salvar" para fora da tela. A cor é opcional; o nome é o que todo mundo digita.
  const [escolhendoCor, setEscolhendoCor] = useState(false);
  const [erro, setErro] = useState<string | null>(null);

  const categorias = useQuery({
    queryKey: ['categorias'],
    queryFn: () => api.get<Categoria[]>('/categorias'),
  });

  const criar = useMutation({
    // Sem cor escolhida, vai sem cor — o mesmo que o cadastro pela tela de categorias.
    mutationFn: (nomeNovo: string) =>
      api.post<Categoria>('/categorias', { nome: nomeNovo, ...(cor && { cor }) }),
    onSuccess: async (categoria) => {
      await clienteDeQuery.invalidateQueries({ queryKey: ['categorias'] });
      aoMudar(categoria.id);
      setCadastrando(false);
      setNome('');
      setCor('');
      setEscolhendoCor(false);
      setErro(null);
    },
    onError: (falha) => setErro(falha instanceof Error ? falha.message : 'Não foi possível criar'),
  });

  const salvar = () => {
    if (nome.trim().length >= 2) criar.mutate(nome.trim());
  };

  if (cadastrando) {
    return (
      <div className="flex flex-col gap-2">
        <Input
          value={nome}
          onChange={(evento) => setNome(evento.target.value)}
          onKeyDown={(evento) => {
            // Enter salva. Sem isto, ele borbulharia para o formulário da importação e
            // enviaria a classificação inteira com a categoria ainda por criar.
            if (evento.key === 'Enter') {
              evento.preventDefault();
              salvar();
            }
          }}
          placeholder="Nome da categoria"
          aria-label="Nome da categoria"
          autoFocus
        />

        {erro && (
          <p role="alert" className="text-xs text-negativo">
            {erro}
          </p>
        )}

        <div className="flex flex-wrap items-center gap-2">
          {/* Largura fixa e igual nos dois: o "Salvar" ficava mais estreito que o "Cancelar" e
              os dois pareciam de pesos diferentes. */}
          <Button tamanho="pequeno" className="w-24" onClick={salvar} disabled={criar.isPending}>
            {criar.isPending ? 'Salvando…' : 'Salvar'}
          </Button>

          <Button
            variante="secundaria"
            tamanho="pequeno"
            className="w-24"
            onClick={() => {
              setCadastrando(false);
              setErro(null);
            }}
          >
            Cancelar
          </Button>

          {!escolhendoCor && (
            <Button variante="fantasma" tamanho="pequeno" onClick={() => setEscolhendoCor(true)}>
              {cor ? (
                <span
                  aria-hidden
                  className="size-3 rounded-full"
                  style={{ backgroundColor: cor }}
                />
              ) : null}
              Escolher cor
            </Button>
          )}
        </div>

        {escolhendoCor && <SeletorDeCor rotulo="Cor (opcional)" atual={cor} aoMudar={setCor} />}
      </div>
    );
  }

  const escolhida = categorias.data?.find((categoria) => categoria.id === valor);

  // Um `select` nativo só desenha texto nas opções, então a cor não cabe na lista aberta.
  // O seletor próprio mostra o ponto em cada opção — a cor é o que ajuda a escolher ao varrer
  // trinta linhas de fatura.
  const opcoes: OpcaoDoCombobox[] = [
    { valor: '', rotulo: 'Sem categoria', ponto: true },

    // Categoria de um lado não serve ao outro: "Salário" não é uma opção de despesa.
    ...(categorias.data ?? [])
      .filter((categoria) => !categoria.direcao || categoria.direcao === direcao)
      .map((categoria) => ({
        valor: categoria.id,
        rotulo: categoria.nome,
        cor: categoria.cor,
        ponto: true,
      })),

    ...(podeEditar ? [{ valor: '__nova__', rotulo: '+ Cadastrar categoria…', fixa: true }] : []),
  ];

  return (
    <Combobox
      rotulo={rotulo}
      placeholderDaBusca="Buscar categoria…"
      textoVazio="Nenhuma categoria encontrada"
      valor={escolhida ? escolhida.id : ''}
      opcoes={opcoes}
      aoMudar={(novo) => {
        if (novo === '__nova__') {
          setCadastrando(true);
          return;
        }

        aoMudar(novo || null);
      }}
    />
  );
}
