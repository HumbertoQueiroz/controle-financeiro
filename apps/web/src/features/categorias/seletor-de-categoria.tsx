import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import type { Categoria, Direcao } from '@controle/shared';
import { api } from '@/lib/api';
import { Button } from '@/components/ui/button';
import { Campo, Input } from '@/components/ui/campo';
import { Painel } from '@/components/ui/painel';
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
      setErro(null);
    },
    onError: (falha) => setErro(falha instanceof Error ? falha.message : 'Não foi possível criar'),
  });

  const salvar = () => {
    if (nome.trim().length >= 2) criar.mutate(nome.trim());
  };

  const cancelar = () => {
    setCadastrando(false);
    setErro(null);
  };

  /**
   * O cadastro abre num painel próprio, por cima de onde a categoria é escolhida.
   *
   * Dentro do seletor, nome, paleta e botões disputavam a altura com o teclado do celular, e o
   * "Salvar" ia parar fora da tela. Em painel de tela cheia, cabe tudo acima do teclado, e a
   * escolha que estava em andamento continua lá embaixo quando ele fecha.
   *
   * Sem `form`: o painel vai para o `body`, mas o evento de envio do React sobe pela árvore de
   * componentes e enviaria o formulário da importação, se houver um em volta.
   */
  const cadastro = (
    <Painel
      aberto={cadastrando}
      aoFechar={cancelar}
      titulo="Nova categoria"
      descricao="A cor é opcional: ela ajuda a reconhecer a categoria na fatura."
      telaCheia
      rodape={
        <>
          <Button variante="secundaria" className="sm:w-28" onClick={cancelar}>
            Cancelar
          </Button>
          <Button className="sm:w-28" onClick={salvar} disabled={criar.isPending}>
            {criar.isPending ? 'Salvando…' : 'Salvar'}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        <Campo rotulo="Nome">
          {(id) => (
            <Input
              id={id}
              value={nome}
              maxLength={60}
              onChange={(evento) => setNome(evento.target.value)}
              onKeyDown={(evento) => {
                // Enter salva. Sem isto, ele borbulharia para o formulário da importação e
                // enviaria a classificação inteira com a categoria ainda por criar.
                if (evento.key === 'Enter') {
                  evento.preventDefault();
                  salvar();
                }
              }}
              placeholder="Ex.: Farmácia"
              autoFocus
            />
          )}
        </Campo>

        <SeletorDeCor rotulo="Cor (opcional)" atual={cor || null} aoMudar={setCor} />

        {erro && (
          <p role="alert" className="text-sm text-negativo">
            {erro}
          </p>
        )}
      </div>
    </Painel>
  );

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
    <>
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

      {cadastro}
    </>
  );
}
