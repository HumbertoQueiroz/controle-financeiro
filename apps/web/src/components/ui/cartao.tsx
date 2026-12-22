import type { HTMLAttributes, ReactNode } from 'react';
import { ArrowLeft } from '@phosphor-icons/react';
import { Link } from 'react-router-dom';
import { cn } from '@/lib/utils';

export function Cartao({ className, ...props }: HTMLAttributes<HTMLDivElement>) {
  return (
    <div
      className={cn(
        // Hierarquia por espaçamento e borda, não por sombra: sombra pesada em lista
        // longa vira ruído e atrapalha a leitura de números.
        'rounded-padrao border border-borda bg-superficie',
        className,
      )}
      {...props}
    />
  );
}

export function TituloDaSecao({
  titulo,
  descricao,
  acao,
  voltar,
}: {
  titulo: string;
  descricao?: string;
  acao?: ReactNode;
  /**
   * Link de volta acima do título, para telas que só se chega a partir de outra — o
   * cartão de origem, o grupo, a pessoa. Sem ele, quem chegou por link direto ou
   * recarregou a página não tem para onde voltar dentro do app.
   */
  voltar?: { para: string; rotulo: string };
}) {
  const conteudo = (
    <div className="flex flex-wrap items-center justify-between gap-3">
      {/* `min-w-0` + `wrap-anywhere`: o título pode ser um nome que a pessoa digitou (o da
          casa, o de alguém), e uma palavra longa sem espaço empurraria a página de lado. */}
      <div className="flex min-w-0 flex-col gap-0.5">
        <h2 className="text-base font-semibold text-texto wrap-anywhere">{titulo}</h2>
        {descricao && <p className="text-sm text-texto-suave wrap-anywhere">{descricao}</p>}
      </div>
      {acao}
    </div>
  );

  if (!voltar) return conteudo;

  return (
    <div className="flex flex-col gap-1">
      <Link
        to={voltar.para}
        className="flex min-h-11 w-fit items-center gap-1 text-sm text-texto-suave transition-colors hover:text-texto"
      >
        <ArrowLeft size={16} aria-hidden />
        {voltar.rotulo}
      </Link>

      {conteudo}
    </div>
  );
}
