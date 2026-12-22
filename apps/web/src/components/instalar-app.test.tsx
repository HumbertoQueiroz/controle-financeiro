import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { InstalarApp } from './instalar-app';

function modoStandalone(ativo: boolean) {
  window.matchMedia = vi.fn().mockReturnValue({
    matches: ativo,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  }) as unknown as typeof window.matchMedia;
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe('InstalarApp', () => {
  it('some quando o app já está instalado', () => {
    modoStandalone(true);
    const { container } = render(<InstalarApp />);

    expect(container).toBeEmptyDOMElement();
  });

  it('mostra o botão quando o navegador oferece a instalação, e chama o prompt', async () => {
    modoStandalone(false);
    render(<InstalarApp />);

    const prompt = vi.fn().mockResolvedValue(undefined);
    const evento = Object.assign(new Event('beforeinstallprompt'), {
      prompt,
      userChoice: Promise.resolve({ outcome: 'accepted' as const }),
    });

    act(() => {
      window.dispatchEvent(evento);
    });

    await userEvent.click(screen.getByRole('button', { name: 'Instalar' }));

    expect(prompt).toHaveBeenCalledOnce();
    // O evento só vale uma vez: depois de usado, o botão sai.
    expect(screen.queryByRole('button', { name: 'Instalar' })).not.toBeInTheDocument();
  });

  it('ensina o caminho do Safari no iPhone', () => {
    modoStandalone(false);
    vi.spyOn(navigator, 'userAgent', 'get').mockReturnValue(
      'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15',
    );
    render(<InstalarApp />);

    expect(screen.getByText('Adicionar à Tela de Início')).toBeInTheDocument();
  });
});
