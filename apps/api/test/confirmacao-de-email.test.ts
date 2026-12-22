import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { limparBanco } from './db.js';
import { criarApp, criarUsuario, logar, SENHA_PADRAO, type App } from './helpers.js';
import { caixaDeSaida } from '../src/lib/envio-de-email.js';

let app: App;

beforeEach(async () => {
  await limparBanco();
  caixaDeSaida.length = 0;
  app = await criarApp();
});

afterEach(() => app.close());

const cadastro = {
  nome: 'Ana Souza',
  email: 'ana@exemplo.com',
  senha: 'Senha-Da-Ana-123',
  aceitaTermos: true,
  aceitaPrivacidade: true,
};

/**
 * Espera a caixa ter `quantos` e-mails. O envio não segura a resposta da rota, então o
 * e-mail chega na caixa um pouco depois dela.
 */
async function esperarCaixa(quantos: number) {
  for (let i = 0; i < 100 && caixaDeSaida.length < quantos; i++) {
    await new Promise((fim) => setTimeout(fim, 20));
  }
}

/** O token do último e-mail mandado para o endereço, lido do link. */
async function tokenDoUltimoEmail(para: string, caminho: string, quantos = 1): Promise<string> {
  await esperarCaixa(quantos);
  const mensagem = [...caixaDeSaida].reverse().find((m) => m.para === para);
  const achado = mensagem?.texto.match(new RegExp(`${caminho}/([A-Za-z0-9_-]+)`));

  if (!achado) throw new Error(`nenhum link ${caminho} para ${para}`);
  return achado[1]!;
}

const post = (url: string, payload: object) => app.inject({ method: 'POST', url, payload });

describe('confirmação de e-mail no cadastro', () => {
  it('cadastra sem sessão e manda o link de confirmação', async () => {
    const resposta = await post('/auth/cadastro', cadastro);

    expect(resposta.statusCode).toBe(201);
    expect(resposta.json()).toEqual({ confirmacaoPendente: true, email: 'ana@exemplo.com' });
    expect(resposta.headers['set-cookie']).toBeUndefined();

    await esperarCaixa(1);
    expect(caixaDeSaida).toHaveLength(1);
    expect(caixaDeSaida[0]!.assunto).toBe('[Peculium] Confirme seu e-mail');
    expect(caixaDeSaida[0]!.texto).toContain('Olá, Ana!');
  });

  it('recusa o login até confirmar, e só depois de a senha conferir', async () => {
    await post('/auth/cadastro', cadastro);

    const senhaErrada = await post('/auth/login', { email: cadastro.email, senha: 'outra' });
    expect(senhaErrada.statusCode).toBe(401);

    const semConfirmar = await post('/auth/login', {
      email: cadastro.email,
      senha: cadastro.senha,
    });
    expect(semConfirmar.statusCode).toBe(403);
    expect(semConfirmar.json().codigo).toBe('EMAIL_NAO_CONFIRMADO');
  });

  it('o link confirma, abre a sessão e não vale de novo', async () => {
    await post('/auth/cadastro', cadastro);
    const token = await tokenDoUltimoEmail(cadastro.email, '/confirmar-email');

    const confirmacao = await post('/auth/confirmar-email', { token });
    expect(confirmacao.statusCode).toBe(200);
    expect(confirmacao.json().email).toBe(cadastro.email);
    expect(String(confirmacao.headers['set-cookie'])).toContain('=');

    const login = await post('/auth/login', { email: cadastro.email, senha: cadastro.senha });
    expect(login.statusCode).toBe(200);

    const deNovo = await post('/auth/confirmar-email', { token });
    expect(deNovo.statusCode).toBe(400);
    expect(deNovo.json().codigo).toBe('LINK_INVALIDO');
  });

  it('reenviar invalida o link anterior', async () => {
    await post('/auth/cadastro', cadastro);
    const primeiro = await tokenDoUltimoEmail(cadastro.email, '/confirmar-email');

    const reenvio = await post('/auth/reenviar-confirmacao', { email: cadastro.email });
    expect(reenvio.statusCode).toBe(200);

    const segundo = await tokenDoUltimoEmail(cadastro.email, '/confirmar-email', 2);
    expect(segundo).not.toBe(primeiro);

    expect((await post('/auth/confirmar-email', { token: primeiro })).statusCode).toBe(400);
    expect((await post('/auth/confirmar-email', { token: segundo })).statusCode).toBe(200);
  });

  it('contas criadas por outros caminhos já nascem confirmadas', async () => {
    await criarUsuario(app, { email: 'bia@exemplo.com' });

    const login = await post('/auth/login', { email: 'bia@exemplo.com', senha: SENHA_PADRAO });
    expect(login.statusCode).toBe(200);
  });
});

describe('esqueci minha senha', () => {
  it('responde igual para e-mail com e sem conta, e só manda para quem tem', async () => {
    await criarUsuario(app, { email: 'bia@exemplo.com' });

    const comConta = await post('/auth/esqueci-senha', { email: 'bia@exemplo.com' });
    const semConta = await post('/auth/esqueci-senha', { email: 'ninguem@exemplo.com' });
    await esperarCaixa(1);
    // Um respiro a mais: se o endereço sem conta fosse gerar e-mail, chegaria aqui.
    await new Promise((fim) => setTimeout(fim, 200));

    expect(comConta.statusCode).toBe(200);
    expect(semConta.statusCode).toBe(200);
    expect(comConta.json()).toEqual(semConta.json());
    expect(caixaDeSaida.map((m) => m.para)).toEqual(['bia@exemplo.com']);
    expect(caixaDeSaida[0]!.assunto).toBe('[Peculium] Redefinir senha');
  });

  it('o link troca a senha uma vez só', async () => {
    await criarUsuario(app, { email: 'bia@exemplo.com' });
    await post('/auth/esqueci-senha', { email: 'bia@exemplo.com' });
    const token = await tokenDoUltimoEmail('bia@exemplo.com', '/redefinir-senha');

    const nova = 'Senha-Nova-Da-Bia-456';
    expect((await post('/auth/redefinir-senha', { token, novaSenha: nova })).statusCode).toBe(200);

    expect(
      (await post('/auth/login', { email: 'bia@exemplo.com', senha: SENHA_PADRAO })).statusCode,
    ).toBe(401);
    await logar(app, 'bia@exemplo.com', nova);

    const deNovo = await post('/auth/redefinir-senha', { token, novaSenha: 'Mais-Uma-Senha-789' });
    expect(deNovo.statusCode).toBe(400);
  });

  it('o link de confirmação não serve para trocar a senha', async () => {
    await post('/auth/cadastro', cadastro);
    const token = await tokenDoUltimoEmail(cadastro.email, '/confirmar-email');

    const resposta = await post('/auth/redefinir-senha', { token, novaSenha: 'Senha-Nova-456' });
    expect(resposta.statusCode).toBe(400);
  });

  it('redefinir a senha também confirma o e-mail pendente', async () => {
    await post('/auth/cadastro', cadastro);
    await post('/auth/esqueci-senha', { email: cadastro.email });
    const token = await tokenDoUltimoEmail(cadastro.email, '/redefinir-senha', 2);

    await post('/auth/redefinir-senha', { token, novaSenha: 'Senha-Nova-Da-Ana-456' });

    const login = await post('/auth/login', {
      email: cadastro.email,
      senha: 'Senha-Nova-Da-Ana-456',
    });
    expect(login.statusCode).toBe(200);
  });
});
