import fp from 'fastify-plugin';
import { ZodError } from 'zod';
import { Prisma } from '@prisma/client';
import { ErroDeDominio } from '../lib/erros.js';

/**
 * Tradutor único de erro para resposta HTTP.
 *
 * Centralizar aqui é o que permite a garantia de privacidade: nenhuma mensagem de erro
 * carrega dado pessoal para fora. O detalhe cru vai para o log, e o cliente recebe uma
 * frase que descreve o problema sem repetir e-mail, valor ou descrição de lançamento.
 */
export default fp(async (app) => {
  app.setErrorHandler((erro, request, reply) => {
    if (erro instanceof ErroDeDominio) {
      return reply.status(erro.status).send({ codigo: erro.codigo, mensagem: erro.message });
    }

    if (erro instanceof ZodError) {
      return reply
        .status(400)
        .send(
          dadosInvalidos(
            erro.issues.map((issue) => ({ campo: issue.path.join('.'), mensagem: issue.message })),
          ),
        );
    }

    // O Fastify converte falha de validação de schema antes de chegar como ZodError: cada
    // item traz o caminho como `/nome/0` e a mensagem do schema compartilhado.
    if (typeof erro === 'object' && erro !== null && 'validation' in erro && erro.validation) {
      const itens = Array.isArray(erro.validation) ? erro.validation : [];

      return reply.status(400).send(
        dadosInvalidos(
          itens.map((item: { instancePath?: string; message?: string }) => ({
            campo: (item.instancePath ?? '').split('/').filter(Boolean).join('.'),
            mensagem: item.message ?? '',
          })),
        ),
      );
    }

    if (erro instanceof Prisma.PrismaClientKnownRequestError) {
      // P2002 é violação de unique. A mensagem do Prisma cita a coluna e às vezes o valor;
      // devolvê-la permitiria descobrir se um e-mail existe só tentando cadastrá-lo.
      if (erro.code === 'P2002') {
        return reply.status(409).send({ codigo: 'CONFLITO', mensagem: 'Registro já existe' });
      }

      if (erro.code === 'P2025') {
        return reply.status(404).send({ codigo: 'NAO_ENCONTRADO', mensagem: 'Não encontrado' });
      }
    }

    request.log.error({ err: erro }, 'erro não tratado');

    return reply.status(500).send({ codigo: 'ERRO_INTERNO', mensagem: 'Erro interno' });
  });
});

interface ProblemaDeCampo {
  campo: string;
  mensagem: string;
}

/**
 * A resposta de validação: o primeiro problema vira a `mensagem` — é a frase que a tela já
 * mostra —, e `campo` diz onde ele está, para a tela pôr o aviso junto do campo. A lista
 * inteira segue em `campos`.
 *
 * A mensagem é a do schema compartilhado ("Use até 60 caracteres"), escrita para o usuário
 * e sem repetir o valor enviado — a garantia de privacidade do tratador continua valendo.
 */
function dadosInvalidos(campos: ProblemaDeCampo[]) {
  const primeiro = campos.find((item) => item.mensagem) ?? null;

  return {
    codigo: 'DADOS_INVALIDOS',
    mensagem: primeiro?.mensagem || 'Dados inválidos',
    campo: primeiro?.campo || null,
    campos,
  };
}
