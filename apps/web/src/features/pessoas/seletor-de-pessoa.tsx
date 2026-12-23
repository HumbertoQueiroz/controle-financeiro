import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import type { Pessoa } from '@controle/shared';
import { api } from '@/lib/api';
import { useAutenticacao } from '@/auth/auth-context';
import { Button } from '@/components/ui/button';
import { Input, Select } from '@/components/ui/campo';
import { PontoDeCor } from '@/components/ui/ponto-de-cor';
import { usePapel } from '@/features/espaco/use-espaco';
import { pessoasEscolhiveis } from './pessoas-escolhiveis';

/**
 * Escolhe uma pessoa da agenda, com cadastro na hora.
 *
 * O cadastro inline existe porque a pessoa aparece **durante** a classificação: descobrir
 * no meio da fatura que o gasto foi do Bruno e ter de sair da tela para cadastrá-lo faria
 * perder tudo que já havia sido classificado.
 *
 * A opção vazia é o apelido do próprio dono (o padrão é "Eu", trocável em Pessoas) — na
 * maioria das linhas a compra é dele, e obrigar a escolher em cada uma seria trabalho
 * repetido. Ela também traz a cor do dono, para reconhecer de relance quem é quem.
 */
export function SeletorDePessoa({
  valor,
  aoMudar,
  rotulo,
  rotuloVazio,
}: {
  valor: string | null;
  aoMudar: (pessoaId: string | null) => void;
  rotulo: string;
  /** Substitui o apelido do dono na opção vazia — "Ninguém" num lançamento à mão. */
  rotuloVazio?: string;
}) {
  const clienteDeQuery = useQueryClient();
  const { usuario } = useAutenticacao();
  // Cadastrar pessoa é escrita: colaborador e leitor levariam 403 ao salvar.
  const { podeEditar } = usePapel();
  const [cadastrando, setCadastrando] = useState(false);
  const [nome, setNome] = useState('');

  const pessoas = useQuery({ queryKey: ['pessoas'], queryFn: () => api.get<Pessoa[]>('/pessoas') });
  const propria = pessoas.data?.find((pessoa) => pessoa.usuarioId === usuario?.id);

  const criar = useMutation({
    mutationFn: (nomeNovo: string) => api.post<Pessoa>('/pessoas', { nome: nomeNovo }),
    onSuccess: async (pessoa) => {
      await clienteDeQuery.invalidateQueries({ queryKey: ['pessoas'] });
      aoMudar(pessoa.id);
      setCadastrando(false);
      setNome('');
    },
  });

  const salvar = () => {
    if (nome.trim().length >= 2) criar.mutate(nome.trim());
  };

  if (cadastrando) {
    return (
      // Campo em cima e botões embaixo, e não os três lado a lado: dividindo a mesma
      // coluna com "Salvar" e "Cancelar", o campo fica com uns 90px e não cabe um nome.
      <div className="flex flex-col gap-2">
        <Input
          value={nome}
          onChange={(evento) => setNome(evento.target.value)}
          onKeyDown={(evento) => {
            // Enter salva. Sem isto, o Enter borbulharia para o formulário da importação
            // e enviaria a classificação inteira com a pessoa ainda por cadastrar.
            if (evento.key === 'Enter') {
              evento.preventDefault();
              salvar();
            }
          }}
          placeholder="Nome da pessoa"
          aria-label="Nome da pessoa"
          autoFocus
        />

        <div className="flex items-center gap-2">
          {/* Largura fixa e igual nos dois: o "Salvar" ficava mais estreito que o "Cancelar" e
              os dois pareciam de pesos diferentes. */}
          <Button tamanho="pequeno" className="w-24" onClick={salvar} disabled={criar.isPending}>
            {criar.isPending ? 'Salvando…' : 'Salvar'}
          </Button>

          <Button
            variante="secundaria"
            tamanho="pequeno"
            className="w-24"
            onClick={() => setCadastrando(false)}
          >
            Cancelar
          </Button>
        </div>
      </div>
    );
  }

  const escolhida = pessoas.data?.find((pessoa) => pessoa.id === valor);
  // Rótulo explícito ("Ninguém") não tem cor — não é ninguém, não tem ponto de quem é.
  const corDoVazio = rotuloVazio ? null : (propria?.cor ?? null);

  return (
    // O ponto fica fora do select: `option` nativo só renderiza texto. Ao lado, ele mostra
    // a cor de quem está escolhido — a mesma cor que a fatura e o rateio usam.
    <span className="flex items-center gap-2">
      <PontoDeCor cor={escolhida?.cor ?? corDoVazio} />

      <Select
        aria-label={rotulo}
        value={valor ?? ''}
        onChange={(evento) => {
          if (evento.target.value === '__nova__') {
            setCadastrando(true);
            return;
          }

          aoMudar(evento.target.value || null);
        }}
      >
        <option value="">{rotuloVazio ?? propria?.nome ?? 'Eu'}</option>

        {pessoasEscolhiveis(pessoas.data, usuario?.id).map((pessoa) => (
          <option key={pessoa.id} value={pessoa.id}>
            {pessoa.nome}
          </option>
        ))}

        {podeEditar && <option value="__nova__">+ Cadastrar pessoa…</option>}
      </Select>
    </span>
  );
}
