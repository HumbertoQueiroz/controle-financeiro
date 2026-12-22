import fp from 'fastify-plugin';
import rateLimit from '@fastify/rate-limit';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import { ErroDeDominio } from '../lib/erros.js';

/**
 * Limite de tentativas: o que impede alguém de testar milhares de senhas numa conta.
 *
 * Três camadas, porque cada ataque passa por uma brecha diferente:
 * - **login por e-mail**: protege uma conta, venha a tentativa de quantos IPs vier. O custo
 *   é que um atacante pode travar o login de alguém por uma janela — 15 minutos, e não
 *   para sempre, por isso;
 * - **login por IP**: um IP testando senhas comuns em muitas contas (credential stuffing);
 * - **geral por IP**: teto folgado em toda a API, contra script em loop.
 *
 * O contador vive na memória do processo. Com uma réplica só (o caso do Railway hoje),
 * é exato; com várias, cada uma conta a sua parte, e o limite efetivo se multiplica —
 * aí vale trocar por um store em Redis.
 */
export interface LimitesDeTentativa {
  /** Tentativas de login por e-mail na janela de 15 minutos. */
  loginPorEmail: number;
  /** Tentativas de login por IP na janela de 15 minutos. */
  loginPorIp: number;
  /** Cadastros por IP na janela de 1 hora. */
  cadastroPorIp: number;
  /** Trocas de senha por conta na janela de 15 minutos. */
  trocaDeSenha: number;
  /** Pedidos de link por e-mail (confirmação ou senha) por endereço, na janela de 1 hora. */
  linkPorEmail: number;
  /** Pedidos de link por e-mail por IP, na janela de 1 hora. */
  linkPorIp: number;
  /** Requisições por IP, em qualquer rota, por minuto. */
  geralPorIp: number;
}

export const LIMITES_PADRAO: LimitesDeTentativa = {
  loginPorEmail: 10,
  loginPorIp: 30,
  cadastroPorIp: 10,
  trocaDeSenha: 10,
  linkPorEmail: 5,
  linkPorIp: 20,
  geralPorIp: 600,
};

// A suíte de integração faz centenas de logins do mesmo 127.0.0.1: com o limite real ela
// passaria a testar o limitador em vez da regra. O teste do limitador passa os reais.
export const LIMITES_SEM_TRAVA: LimitesDeTentativa = {
  loginPorEmail: 1_000_000,
  loginPorIp: 1_000_000,
  cadastroPorIp: 1_000_000,
  trocaDeSenha: 1_000_000,
  linkPorEmail: 1_000_000,
  linkPorIp: 1_000_000,
  geralPorIp: 1_000_000,
};

const QUINZE_MINUTOS = 15 * 60 * 1000;
const UMA_HORA = 60 * 60 * 1000;

function emMinutos(ms: number): string {
  const minutos = Math.max(1, Math.ceil(ms / 60_000));
  return minutos === 1 ? '1 minuto' : `${minutos} minutos`;
}

function erroDeLimite(_request: FastifyRequest, contexto: { ttl: number }) {
  // A mensagem não diz qual limite estourou nem quantas tentativas restavam: isso
  // ajudaria quem está tentando calibrar o ataque.
  return new ErroDeDominio(
    `Muitas tentativas. Espere ${emMinutos(contexto.ttl)} e tente de novo.`,
    429,
    'MUITAS_TENTATIVAS',
  );
}

function emailDoCorpo(request: FastifyRequest): string {
  const corpo = request.body as { email?: unknown } | undefined;
  const email = typeof corpo?.email === 'string' ? corpo.email.trim().toLowerCase() : '';

  return `email:${email}`;
}

type Verificacao = ReturnType<FastifyInstance['createRateLimit']>;
type Barreira = (request: FastifyRequest) => Promise<void>;

declare module 'fastify' {
  interface FastifyInstance {
    limitarLogin: Barreira;
    limitarCadastro: Barreira;
    limitarTrocaDeSenha: Barreira;
    limitarPedidoDeLink: Barreira;
  }
}

/**
 * Junta verificações num preHandler. Não usa o `app.rateLimit()` do plugin: ele marca a
 * requisição como já conferida, e o limite geral, que roda antes, fazia o do login ser
 * pulado em silêncio. O `createRateLimit` só conta e responde, sem essa marca.
 */
function barreira(...verificacoes: Verificacao[]): Barreira {
  return async (request) => {
    // Todas contam, mesmo depois de uma estourar: senão o contador por IP pararia de
    // subir enquanto o do e-mail estivesse travado.
    const resultados = await Promise.all(verificacoes.map((verificar) => verificar(request)));
    // `isAllowed: true` só vem de IP em lista de liberação, que não usamos.
    const estourado = resultados.find((resultado) => !resultado.isAllowed && resultado.isExceeded);

    if (estourado && !estourado.isAllowed) throw erroDeLimite(request, estourado);
  };
}

export default fp<{ limites: LimitesDeTentativa }>(async (app, { limites }) => {
  await app.register(rateLimit, {
    global: true,
    max: limites.geralPorIp,
    timeWindow: 60 * 1000,
    errorResponseBuilder: erroDeLimite,
  });

  // Rodam no preHandler, depois da validação do corpo: é o que deixa o e-mail disponível
  // para a chave, e o que impede um corpo inválido de gastar tentativa.
  app.decorate(
    'limitarLogin',
    barreira(
      app.createRateLimit({
        max: limites.loginPorIp,
        timeWindow: QUINZE_MINUTOS,
        keyGenerator: (request) => `login-ip:${request.ip}`,
      }),
      app.createRateLimit({
        max: limites.loginPorEmail,
        timeWindow: QUINZE_MINUTOS,
        keyGenerator: (request) => `login-${emailDoCorpo(request)}`,
      }),
    ),
  );

  app.decorate(
    'limitarCadastro',
    barreira(
      app.createRateLimit({
        max: limites.cadastroPorIp,
        timeWindow: UMA_HORA,
        keyGenerator: (request) => `cadastro-ip:${request.ip}`,
      }),
    ),
  );

  app.decorate(
    'limitarTrocaDeSenha',
    barreira(
      app.createRateLimit({
        max: limites.trocaDeSenha,
        timeWindow: QUINZE_MINUTOS,
        // Por conta, não por IP: quem já está logado e tenta adivinhar a senha atual.
        keyGenerator: (request) => `senha:${request.usuario?.id ?? request.ip}`,
      }),
    ),
  );

  // Cada pedido manda um e-mail de verdade, que custa cota do Resend e enche a caixa de
  // alguém. Por endereço, para ninguém usar o Peculium para inundar a caixa de outra
  // pessoa; por IP, para um script não varrer uma lista de endereços.
  app.decorate(
    'limitarPedidoDeLink',
    barreira(
      app.createRateLimit({
        max: limites.linkPorIp,
        timeWindow: UMA_HORA,
        keyGenerator: (request) => `link-ip:${request.ip}`,
      }),
      app.createRateLimit({
        max: limites.linkPorEmail,
        timeWindow: UMA_HORA,
        keyGenerator: (request) => `link-${emailDoCorpo(request)}`,
      }),
    ),
  );
});
