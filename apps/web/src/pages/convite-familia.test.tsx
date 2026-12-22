import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type * as ModuloDaApi from '@/lib/api';

const { get, post } = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn() }));

vi.mock('@/lib/api', async (original) => ({
  ...(await original<typeof ModuloDaApi>()),
  api: { get, post },
  definirEspacoAtivo: vi.fn(),
}));

import { ProvedorDeAutenticacao } from '@/auth/auth-context';
import { RotaProtegida } from '@/auth/rotas-protegidas';
import { ApiError } from '@/lib/api';
import { ConviteFamilia } from './convite-familia';

const USUARIO = {
  id: '00000000-0000-4000-8000-000000000001',
  nome: 'Nova Pessoa',
  email: 'nova@exemplo.test',
  papel: 'USER',
  precisaTrocarSenha: false,
  precisaAceitarTermos: false,
  cor: null,
  espacos: [],
};

/**
 * Criar a conta pelo convite da família e cair na casa, não no login (INI-002, rodada 4).
 *
 * A página abre deslogada, então a sessão em cache é `null`. Se ela não for trocada pelo
 * usuário que o aceite devolve antes de navegar, a rota protegida manda para /entrar.
 */
describe('convite da família, sem conta', () => {
  beforeEach(() => {
    get.mockReset();
    post.mockReset();
    get.mockImplementation((caminho: string) => {
      if (caminho === '/auth/eu')
        return Promise.reject(new ApiError(401, { codigo: 'NAO_AUTENTICADO', mensagem: '' }));

      return Promise.resolve({
        espaco: 'Casa',
        convidadoPor: 'Dono',
        email: USUARIO.email,
        papel: 'EDITOR',
        expiraEm: new Date(),
        jaTemConta: false,
      });
    });
    post.mockResolvedValue(USUARIO);
  });

  it('entra na Família logo depois de criar a conta', async () => {
    render(
      <QueryClientProvider client={new QueryClient()}>
        <MemoryRouter initialEntries={['/convite-familia/abc']}>
          <ProvedorDeAutenticacao>
            <Routes>
              <Route path="/convite-familia/:token" element={<ConviteFamilia />} />
              <Route path="/entrar" element={<p>tela de login</p>} />
              <Route element={<RotaProtegida />}>
                <Route path="/app/familia" element={<p>tela da família</p>} />
              </Route>
            </Routes>
          </ProvedorDeAutenticacao>
        </MemoryRouter>
      </QueryClientProvider>,
    );

    await userEvent.type(await screen.findByLabelText('Seu nome'), 'Nova Pessoa');
    await userEvent.type(screen.getByLabelText('Senha'), 'senha-forte-123');
    await userEvent.type(screen.getByLabelText('Repita a senha'), 'senha-forte-123');
    for (const caixa of screen.getAllByRole('checkbox')) await userEvent.click(caixa);
    await userEvent.click(screen.getByRole('button', { name: 'Criar conta e entrar' }));

    expect(await screen.findByText('tela da família')).toBeTruthy();
    expect(screen.queryByText('tela de login')).toBeNull();
  });
});
