import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { limparBanco } from './db.js';
import { criarUsuario, SENHA_PADRAO } from './helpers.js';

// Depois de helpers.js, que aponta o ambiente para o banco de teste.
const { buildApp } = await import('../src/app.js');
const { LIMITES_SEM_TRAVA } = await import('../src/plugins/limite-de-tentativas.js');

type App = Awaited<ReturnType<typeof buildApp>>;

const tentarLogin = (app: App, email: string, senha: string, ip = '203.0.113.1') =>
  app.inject({
    method: 'POST',
    url: '/auth/login',
    payload: { email, senha },
    remoteAddress: ip,
  });

describe('limite de tentativas de login', () => {
  let app: App;

  beforeAll(async () => {
    // Limites baixos de propósito: o teste confere o comportamento, não o número.
    app = await buildApp({
      limites: { ...LIMITES_SEM_TRAVA, loginPorEmail: 3, loginPorIp: 5 },
    });
    await limparBanco();
    await criarUsuario(app, { email: 'alvo@exemplo.test' });
    await criarUsuario(app, { email: 'outra@exemplo.test' });
  });

  afterAll(async () => {
    await app.close();
    await limparBanco();
  });

  it('trava a conta depois de errar a senha demais, mesmo vindo de IPs diferentes', async () => {
    for (const ip of ['198.51.100.1', '198.51.100.2', '198.51.100.3']) {
      const resposta = await tentarLogin(app, 'alvo@exemplo.test', 'Senha-Errada-123', ip);
      expect(resposta.statusCode).toBe(401);
    }

    // Nem a senha certa passa enquanto a janela não acaba: senão o atacante saberia
    // que acertou só por ter recebido um 200 em vez de um 429.
    const bloqueada = await tentarLogin(app, 'ALVO@exemplo.test', SENHA_PADRAO, '198.51.100.4');

    expect(bloqueada.statusCode).toBe(429);
    expect(bloqueada.json()).toMatchObject({ codigo: 'MUITAS_TENTATIVAS' });
    expect(bloqueada.json().mensagem).toMatch(/Espere \d+ minutos?/);
  });

  it('não trava outra conta por causa da conta atacada', async () => {
    const resposta = await tentarLogin(app, 'outra@exemplo.test', SENHA_PADRAO, '198.51.100.9');

    expect(resposta.statusCode).toBe(200);
  });

  it('trava um IP que tenta muitas contas', async () => {
    const ip = '192.0.2.50';
    const respostas = [];

    for (let indice = 0; indice < 6; indice += 1) {
      respostas.push(await tentarLogin(app, `conta${indice}@exemplo.test`, 'Senha-Errada-123', ip));
    }

    expect(respostas.slice(0, 5).every((resposta) => resposta.statusCode === 401)).toBe(true);
    expect(respostas[5]!.statusCode).toBe(429);
  });

  it('corpo inválido não gasta tentativa', async () => {
    for (let indice = 0; indice < 5; indice += 1) {
      const resposta = await app.inject({
        method: 'POST',
        url: '/auth/login',
        payload: { email: 'nao-e-email' },
        remoteAddress: '192.0.2.77',
      });
      expect(resposta.statusCode).toBe(400);
    }

    const valida = await tentarLogin(app, 'outra@exemplo.test', SENHA_PADRAO, '192.0.2.77');
    expect(valida.statusCode).toBe(200);
  });
});
