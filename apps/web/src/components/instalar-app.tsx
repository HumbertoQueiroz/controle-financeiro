import { DeviceMobile } from '@phosphor-icons/react';
import { Button } from '@/components/ui/button';
import { Cartao } from '@/components/ui/cartao';
import { useInstalacao } from '@/lib/instalacao';

/**
 * Convite para instalar o app na tela inicial.
 *
 * O navegador também oferece a instalação por conta própria, mas num ícone pequeno da
 * barra de endereço que quase ninguém nota. Já instalado, o cartão some: não há o que
 * oferecer. No iPhone não existe botão de instalar, então o cartão ensina o caminho.
 */
export function InstalarApp() {
  const { situacao, instalar } = useInstalacao();

  if (situacao === 'instalado') return null;

  return (
    <Cartao className="flex flex-col gap-4 p-5">
      <div className="flex items-start gap-3">
        <DeviceMobile size={24} className="shrink-0 text-destaque" aria-hidden />
        <div className="flex min-w-0 flex-col gap-1">
          <h2 className="text-base font-semibold text-texto">Instalar o app</h2>
          <p className="text-sm text-texto-suave">
            Abre direto da tela inicial, em tela cheia e sem a barra do navegador.
          </p>
        </div>
      </div>

      {situacao === 'pode-instalar' && (
        <Button className="w-fit" onClick={() => void instalar()}>
          Instalar
        </Button>
      )}

      {situacao === 'ios' && (
        <p className="text-sm text-texto">
          No Safari, toque em <strong>Compartilhar</strong> e depois em{' '}
          <strong>Adicionar à Tela de Início</strong>.
        </p>
      )}

      {situacao === 'indisponivel' && (
        <p className="text-sm text-texto">
          Use o menu do navegador: <strong>Instalar app</strong> ou{' '}
          <strong>Adicionar à tela inicial</strong>. Se a opção não aparecer, abra o site pelo
          Chrome, Edge ou Safari.
        </p>
      )}
    </Cartao>
  );
}
