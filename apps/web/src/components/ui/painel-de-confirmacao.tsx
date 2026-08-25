import type { ReactNode } from 'react';
import { Button } from '@/components/ui/button';
import { Painel } from '@/components/ui/painel';

/**
 * Confirmação de ação destrutiva.
 *
 * Existe para não haver oito versões da mesma pergunta espalhadas pelas telas. Toda exclusão
 * do sistema passa por aqui, e o padrão fica num lugar só: o que vai acontecer escrito por
 * extenso, Cancelar à esquerda, botão destrutivo à direita.
 *
 * **A descrição diz o efeito, não repete o título.** "Tem certeza?" não informa nada — o que
 * a pessoa precisa saber é o que some, o que fica, e se dá para desfazer. Num app de dinheiro
 * essa diferença decide se ela clica.
 *
 * O erro aparece **dentro** do painel, e não numa faixa atrás dele: quem acabou de confirmar
 * está olhando para cá, e um aviso no fundo da tela passaria despercebido enquanto o painel
 * some sozinho como se tivesse dado certo.
 */
export function PainelDeConfirmacao({
  aberto,
  titulo,
  descricao,
  rotuloDeConfirmar = 'Excluir',
  rotuloEmAndamento = 'Excluindo…',
  emAndamento,
  erro,
  children,
  aoFechar,
  aoConfirmar,
}: {
  aberto: boolean;
  titulo: string;
  /** O que vai acontecer, por extenso. É o que decide o clique. */
  descricao: string;
  rotuloDeConfirmar?: string;
  rotuloEmAndamento?: string;
  emAndamento?: boolean;
  erro?: string | null;
  /** Detalhe extra — o item em questão, um aviso a mais. Opcional. */
  children?: ReactNode;
  aoFechar: () => void;
  aoConfirmar: () => void;
}) {
  return (
    <Painel
      aberto={aberto}
      aoFechar={aoFechar}
      titulo={titulo}
      descricao={descricao}
      rodape={
        <>
          {/* Cancelar primeiro na ordem do DOM: no celular o rodapé empilha em
              `flex-col-reverse`, e é o destrutivo que precisa ficar longe do polegar. */}
          <Button variante="secundaria" onClick={aoFechar} disabled={emAndamento}>
            Cancelar
          </Button>

          <Button variante="destrutiva" onClick={aoConfirmar} disabled={emAndamento}>
            {emAndamento ? rotuloEmAndamento : rotuloDeConfirmar}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-3">
        {children}

        {erro && (
          <p role="alert" className="text-sm text-negativo">
            {erro}
          </p>
        )}
      </div>
    </Painel>
  );
}
