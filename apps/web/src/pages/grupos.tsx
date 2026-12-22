import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Plus } from '@phosphor-icons/react';
import { useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import type { Grupo } from '@controle/shared';
import { api } from '@/lib/api';
import { erroDaFalha, useEnvioUnico } from '@/lib/erros';
import { usePapel } from '@/features/espaco/use-espaco';
import { Button } from '@/components/ui/button';
import { Campo, Input } from '@/components/ui/campo';
import { Cartao, TituloDaSecao } from '@/components/ui/cartao';
import { Carregando, Erro, Vazio } from '@/components/ui/estados';
import { Painel } from '@/components/ui/painel';

export function Grupos() {
  const clienteDeQuery = useQueryClient();
  const [aberto, setAberto] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const { podeEditar } = usePapel();
  const enviarUmaVez = useEnvioUnico();

  const lista = useQuery({ queryKey: ['grupos'], queryFn: () => api.get<Grupo[]>('/grupos') });

  const criar = useMutation({
    mutationFn: (nome: string) => api.post<Grupo>('/grupos', { nome }),
    onSuccess: async () => {
      setAberto(false);
      await clienteDeQuery.invalidateQueries({ queryKey: ['grupos'] });
    },
    onError: (falha) => setErro(erroDaFalha(falha, 'Não foi possível criar o grupo').mensagem),
  });

  const abrir = () => {
    setErro(null);
    setAberto(true);
  };

  const aoEnviar = (evento: FormEvent<HTMLFormElement>) => {
    evento.preventDefault();
    const nome = String(new FormData(evento.currentTarget).get('nome'));
    setErro(null);
    enviarUmaVez(() => criar.mutateAsync(nome));
  };

  return (
    <>
      <TituloDaSecao
        voltar={{ para: '/app/mais', rotulo: 'Mais' }}
        titulo="Grupos"
        descricao="Divida as contas do rolê e feche o mês sabendo quem paga quem."
        acao={
          podeEditar && (
            <Button onClick={abrir}>
              <Plus size={18} aria-hidden />
              Novo grupo
            </Button>
          )
        }
      />

      {lista.isLoading && <Carregando />}
      {lista.isError && (
        <Erro mensagem="Não foi possível carregar" aoTentarDeNovo={() => lista.refetch()} />
      )}

      {lista.data?.length === 0 && (
        <Vazio
          titulo="Nenhum grupo ainda"
          descricao={
            podeEditar
              ? 'Crie um grupo para dividir despesas com seus amigos.'
              : 'Quando alguém da casa criar um grupo, ele aparece aqui.'
          }
          acao={podeEditar ? <Button onClick={abrir}>Criar grupo</Button> : undefined}
        />
      )}

      {lista.data && lista.data.length > 0 && (
        <ul className="flex flex-col gap-2">
          {lista.data.map((grupo) => (
            <li key={grupo.id}>
              <Link to={`/app/grupos/${grupo.id}`}>
                <Cartao className="flex min-h-14 items-center justify-between gap-3 p-4 transition-colors hover:bg-superficie-2">
                  <div className="flex min-w-0 flex-col gap-0.5">
                    <p className="font-medium text-texto wrap-anywhere">{grupo.nome}</p>
                    <p className="text-xs text-texto-suave">
                      {grupo.quantidadeDeMembros} participante(s)
                    </p>
                  </div>
                </Cartao>
              </Link>
            </li>
          ))}
        </ul>
      )}

      <Painel aberto={aberto} aoFechar={() => setAberto(false)} titulo="Novo grupo">
        <form onSubmit={aoEnviar} className="flex flex-col gap-4">
          <Campo rotulo="Nome do grupo" erro={erro ?? undefined}>
            {(id) => (
              <Input id={id} name="nome" placeholder="Amigos" maxLength={80} required autoFocus />
            )}
          </Campo>

          <Button type="submit" largura="cheia" disabled={criar.isPending}>
            {criar.isPending ? 'Criando…' : 'Criar'}
          </Button>
        </form>
      </Painel>
    </>
  );
}
