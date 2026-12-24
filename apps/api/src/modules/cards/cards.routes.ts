import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import {
  acessoAoCartaoSchema,
  atualizarAcessoAoCartaoSchema,
  cartaoQueUsoSchema,
  atualizarCartaoSchema,
  atualizarParcelamentoSchema,
  cartaoSchema,
  confirmarImportacaoSchema,
  criarCartaoSchema,
  detalheDaFaturaSchema,
  faturaSchema,
  lancamentoDaFaturaSchema,
  lancamentoSchema,
  mesDeReferenciaSchema,
  parcelamentoSchema,
  previaDaImportacaoSchema,
  observarLancamentoSchema,
  categorizarLancamentoSchema,
  ratearLancamentoSchema,
  resultadoDaExclusaoSchema,
  resultadoDaImportacaoSchema,
} from '@controle/shared';
import { z } from 'zod';
import { ErroDeRegra } from '../../lib/erros.js';
import * as service from './cards.service.js';
import * as lancamentos from '../entries/entries.service.js';
import * as importacao from '../imports/imports.service.js';
import * as parcelamentos from '../imports/parcelamentos.service.js';

const paramsId = z.object({ id: z.string().uuid() });
const ok = z.object({ ok: z.boolean() });

/** Fatura de banco raramente passa de alguns milhares de linhas. */
const TAMANHO_MAXIMO_DO_ARQUIVO = 5 * 1024 * 1024;

export async function cardsRoutes(app: FastifyInstance) {
  const rotas = app.withTypeProvider<ZodTypeProvider>();

  rotas.addHook('preHandler', app.requireAuth);

  rotas.get('/cartoes', { schema: { response: { 200: z.array(cartaoSchema) } } }, async (request) =>
    service.listar(app.prisma, request.contexto!),
  );

  // Antes de `/cartoes/:id`: o resumo do familiar, os cartões de outros membros em que ele
  // tem compra. Leitura, para qualquer papel.
  rotas.get(
    '/cartoes/que-uso',
    { schema: { response: { 200: z.array(cartaoQueUsoSchema) } } },
    async (request) => service.listarCartoesQueUso(app.prisma, request.contexto!),
  );

  // As suas compras no cartão de outro membro, e só elas.
  rotas.get(
    '/cartoes/que-uso/:id/compras',
    { schema: { params: paramsId, response: { 200: z.array(lancamentoSchema) } } },
    async (request) =>
      lancamentos.listarComprasNoCartao(app.prisma, request.contexto!, request.params.id),
  );

  // O que cada membro vê do cartão. Só o titular: `carregarCartaoDoDono` em modo de escrita.
  rotas.get(
    '/cartoes/:id/acessos',
    { schema: { params: paramsId, response: { 200: z.array(acessoAoCartaoSchema) } } },
    async (request) => service.listarAcessos(app.prisma, request.params.id, request.contexto!),
  );

  rotas.put(
    '/cartoes/:id/acessos/:usuarioId',
    {
      schema: {
        params: z.object({ id: z.string().uuid(), usuarioId: z.string().uuid() }),
        body: atualizarAcessoAoCartaoSchema,
        response: { 200: acessoAoCartaoSchema },
      },
    },
    async (request) =>
      service.atualizarAcesso(
        app.prisma,
        request.params.id,
        request.params.usuarioId,
        request.contexto!,
        request.body,
      ),
  );

  rotas.post(
    '/cartoes',
    { schema: { body: criarCartaoSchema, response: { 201: cartaoSchema } } },
    async (request, reply) =>
      reply.status(201).send(await service.criar(app.prisma, request.contexto!, request.body)),
  );

  rotas.patch(
    '/cartoes/:id',
    { schema: { params: paramsId, body: atualizarCartaoSchema, response: { 200: cartaoSchema } } },
    async (request) =>
      service.atualizar(app.prisma, request.params.id, request.contexto!, request.body),
  );

  rotas.get(
    '/cartoes/:id/faturas',
    { schema: { params: paramsId, response: { 200: z.array(faturaSchema) } } },
    async (request) => service.listarFaturas(app.prisma, request.params.id, request.contexto!),
  );

  rotas.get(
    '/faturas/:id',
    { schema: { params: paramsId, response: { 200: detalheDaFaturaSchema } } },
    async (request) => service.buscarFatura(app.prisma, request.params.id, request.contexto!),
  );

  rotas.get(
    '/faturas/:id/lancamentos',
    { schema: { params: paramsId, response: { 200: z.array(lancamentoDaFaturaSchema) } } },
    async (request) => service.listarLancamentos(app.prisma, request.params.id, request.contexto!),
  );

  rotas.post(
    '/faturas/:id/fechar',
    { schema: { params: paramsId, response: { 200: ok } } },
    async (request) => service.fecharFatura(app.prisma, request.params.id, request.contexto!),
  );

  /** A observação da linha da fatura — o único campo dela que a pessoa pode escrever. */
  rotas.patch(
    '/lancamentos/:id/observacao',
    { schema: { params: paramsId, body: observarLancamentoSchema, response: { 200: ok } } },
    async (request) =>
      service.observarLancamento(
        app.prisma,
        request.params.id,
        request.contexto!,
        request.body.observacao,
      ),
  );

  /** A categoria da linha da fatura, corrigível depois da importação. */
  rotas.patch(
    '/lancamentos/:id/categoria',
    { schema: { params: paramsId, body: categorizarLancamentoSchema, response: { 200: ok } } },
    async (request) =>
      service.categorizarLancamento(
        app.prisma,
        request.params.id,
        request.contexto!,
        request.body.categoriaId,
      ),
  );

  /** Rateia a compra entre pessoas, ou desfaz o rateio com uma lista vazia. */
  rotas.put(
    '/lancamentos/:id/rateio',
    { schema: { params: paramsId, body: ratearLancamentoSchema, response: { 200: ok } } },
    async (request) =>
      service.ratearLancamento(app.prisma, request.params.id, request.contexto!, request.body),
  );

  /**
   * Apaga uma linha da fatura.
   *
   * Sob `/faturas/` e não em `/lancamentos/:id`, que já é o título a pagar/receber do módulo
   * de obrigações. São coisas diferentes — uma é linha de extrato, a outra é dívida — e o
   * caminho precisa dizer qual delas está sendo apagada.
   */
  rotas.delete(
    '/faturas/lancamentos/:id',
    { schema: { params: paramsId, response: { 200: ok } } },
    async (request) => service.excluirLancamento(app.prisma, request.params.id, request.contexto!),
  );

  /**
   * Primeira fase: lê o arquivo e devolve o que encontrou, sem gravar.
   *
   * `multipart` em vez de JSON com o CSV embutido: o arquivo vem do disco do usuário e
   * pode ter alguns megabytes, e base64 dentro de JSON o inflaria em um terço sem ganho.
   */
  rotas.post(
    '/cartoes/:id/importacoes/previa',
    { schema: { params: paramsId, response: { 200: previaDaImportacaoSchema } } },
    async (request) => {
      const arquivo = await request.file({ limits: { fileSize: TAMANHO_MAXIMO_DO_ARQUIVO } });

      if (!arquivo) {
        throw new ErroDeRegra('Envie o arquivo da fatura, em CSV ou OFX');
      }

      const conteudo = await arquivo.toBuffer();

      if (arquivo.file.truncated) {
        throw new ErroDeRegra('O arquivo excede o tamanho máximo de 5 MB');
      }

      // O mês vem junto do arquivo, no mesmo multipart: é ele que define a fatura de
      // todas as linhas, e sem ele a prévia teria de adivinhar.
      //
      // O tipo de `fields` cobre o caso de um campo repetido, que aqui não acontece — daí
      // a checagem em vez do acesso direto.
      const campoDoMes = arquivo.fields.mes;
      const mes = mesDeReferenciaSchema.parse(
        campoDoMes && !Array.isArray(campoDoMes) && campoDoMes.type === 'field'
          ? String(campoDoMes.value)
          : '',
      );

      return importacao.analisarArquivo(
        app.prisma,
        request.contexto!,
        request.params.id,
        { nome: arquivo.filename, conteudo },
        mes,
      );
    },
  );

  /** Segunda fase: grava o que a pessoa classificou. */
  rotas.post(
    '/cartoes/:id/importacoes',
    {
      schema: {
        params: paramsId,
        body: confirmarImportacaoSchema,
        response: { 201: resultadoDaImportacaoSchema },
      },
    },
    async (request, reply) =>
      reply
        .status(201)
        .send(
          await importacao.confirmarImportacao(
            app.prisma,
            request.contexto!,
            request.params.id,
            request.body,
          ),
        ),
  );

  rotas.get('/cartoes/:id/importacoes', { schema: { params: paramsId } }, async (request) =>
    importacao.listarImportacoes(app.prisma, request.params.id, request.contexto!),
  );

  /** Desfaz uma importação: apaga o que ela criou e recalcula as faturas. */
  rotas.delete(
    '/cartoes/:id/importacoes/:importacaoId',
    {
      schema: {
        params: z.object({ id: z.string().uuid(), importacaoId: z.string().uuid() }),
        response: { 200: resultadoDaExclusaoSchema },
      },
    },
    async (request) =>
      importacao.excluirImportacao(
        app.prisma,
        request.params.id,
        request.contexto!,
        request.params.importacaoId,
      ),
  );

  // ------------------------------------------------------------------
  // Parcelamentos
  // ------------------------------------------------------------------
  rotas.get(
    '/parcelamentos',
    { schema: { response: { 200: z.array(parcelamentoSchema) } } },
    async (request) => parcelamentos.listar(app.prisma, request.contexto!),
  );

  rotas.patch(
    '/parcelamentos/:id',
    {
      schema: { params: paramsId, body: atualizarParcelamentoSchema, response: { 200: ok } },
    },
    async (request) =>
      parcelamentos.trocarResponsavel(
        app.prisma,
        request.params.id,
        request.contexto!,
        request.body.responsavelPessoaId,
      ),
  );

  rotas.delete(
    '/parcelamentos/:id',
    {
      schema: {
        params: paramsId,
        response: { 200: z.object({ ok: z.boolean(), parcelasRemovidas: z.number() }) },
      },
    },
    async (request) => parcelamentos.excluir(app.prisma, request.params.id, request.contexto!),
  );
}
