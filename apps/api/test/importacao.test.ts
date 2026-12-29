import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { limparBanco } from './db.js';
import { criarApp, criarUsuario, logar, type App } from './helpers.js';
import { sincronizarFatura } from '../src/modules/cards/faturas.service.js';

const fixtures = resolve(dirname(fileURLToPath(import.meta.url)), 'fixtures/csv');
const fixturesOfx = resolve(dirname(fileURLToPath(import.meta.url)), 'fixtures/ofx');

let app: App;
let cookie: string;
let cartaoId: string;

beforeEach(async () => {
  await limparBanco();
  app = await criarApp();
  await criarUsuario(app, { email: 'ana@exemplo.com', nome: 'Ana' });
  cookie = await logar(app, 'ana@exemplo.com');

  const cartao = await app.inject({
    method: 'POST',
    url: '/cartoes',
    headers: { cookie },
    payload: { nome: 'Nubank', diaDeFechamento: 25, diaDeVencimento: 5, compartilhado: true },
  });

  cartaoId = cartao.json().id;
});

afterEach(() => app.close());

/** Monta o corpo multipart à mão: o inject não tem helper para upload. */
function corpoMultipart(nomeDoArquivo: string, mes = '2026-08') {
  const limite = '----ControleFinanceiroTeste';
  const conteudo = readFileSync(
    resolve(nomeDoArquivo.endsWith('.ofx') ? fixturesOfx : fixtures, nomeDoArquivo),
  );

  // O mês vem antes do arquivo, como no formulário da tela: é ele que define a fatura de
  // todas as linhas, e o servidor consome o arquivo por último.
  const campoDoMes = Buffer.from(
    `--${limite}\r\n` + 'Content-Disposition: form-data; name="mes"\r\n\r\n' + `${mes}\r\n`,
  );

  const cabecalho = Buffer.from(
    `--${limite}\r\n` +
      `Content-Disposition: form-data; name="arquivo"; filename="${nomeDoArquivo}"\r\n` +
      'Content-Type: text/csv\r\n\r\n',
  );

  return {
    headers: { 'content-type': `multipart/form-data; boundary=${limite}` },
    payload: Buffer.concat([campoDoMes, cabecalho, conteudo, Buffer.from(`\r\n--${limite}--\r\n`)]),
  };
}

function analisar(arquivo: string, cookieDoUsuario = cookie, cartao = cartaoId, mes = '2026-08') {
  const { headers, payload } = corpoMultipart(arquivo, mes);

  return app.inject({
    method: 'POST',
    url: `/cartoes/${cartao}/importacoes/previa`,
    headers: { ...headers, cookie: cookieDoUsuario },
    payload,
  });
}

interface LinhaDaPrevia {
  chave: string;
  data: string;
  descricao: string;
  valor: string;
  faturaSugerida: string;
  parcelaNumero: number | null;
  parcelaTotal: number | null;
  ocorrencia: number;
  categoriaSugerida?: string | null;
  acaoSugerida?: 'REGISTRAR' | 'IGNORAR' | 'SALDO_ANTERIOR';
}

/** Confirma aceitando as sugestões da prévia, com o responsável que for informado. */
function confirmar(
  previa: {
    lancamentos: LinhaDaPrevia[];
    lancamentosConhecidos?: LinhaDaPrevia[];
    novosParcelamentos: LinhaDaPrevia[];
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    parcelamentosAnteriores?: any[];
    pagamentos: LinhaDaPrevia[];
  },
  opcoes: {
    mesSelecionado: string;
    responsaveis?: Record<string, string | null>;
    /**
     * Rateio lançado já na classificação, indexado pelo **valor** da linha.
     *
     * Pelo valor e não pela descrição: o fixture tem duas linhas do mesmo lugar, e cotas de
     * R$ 58 aplicadas às duas fariam a compra de R$ 11 ser recusada por excedente.
     */
    cotas?: Record<string, { pessoaId: string; valor: string }[]>;
    categorias?: Record<string, string | null>;
    observacoes?: Record<string, string | null>;
    /** Ids de lançamentos da fatura que não vieram no arquivo e devem sair. */
    aRemover?: string[];
    divergenciaAceita?: boolean;
    excedenteAceito?: boolean;
    /** O que fazer com as linhas de pagamento; o padrão segue a sugestão da prévia. */
    acaoDoPagamento?: 'REGISTRAR' | 'IGNORAR' | 'SALDO_ANTERIOR';
    /** A fatura de destino do pagamento, quando o teste precisa mandá-lo para outro mês. */
    faturaDoPagamento?: string;
  },
) {
  const classificar = (linha: LinhaDaPrevia) => ({
    chave: linha.chave,
    data: linha.data,
    descricao: linha.descricao,
    valor: linha.valor,
    fatura: linha.faturaSugerida,
    responsavelPessoaId: opcoes.responsaveis?.[linha.descricao] ?? null,
    cotas: opcoes.cotas?.[linha.valor] ?? [],
    categoriaId: opcoes.categorias?.[linha.descricao] ?? null,
    observacao: opcoes.observacoes?.[linha.descricao] ?? null,
    parcelaNumero: linha.parcelaNumero,
    parcelaTotal: linha.parcelaTotal,
    ocorrencia: linha.ocorrencia,
  });

  return app.inject({
    method: 'POST',
    url: `/cartoes/${cartaoId}/importacoes`,
    headers: { cookie },
    payload: {
      nomeDoArquivo: 'fatura.csv',
      mesSelecionado: opcoes.mesSelecionado,
      // Como na tela: os já conhecidos vão junto, e o banco os descarta.
      lancamentos: [...previa.lancamentos, ...(previa.lancamentosConhecidos ?? [])].map(
        classificar,
      ),
      novosParcelamentos: previa.novosParcelamentos.map(classificar),
      // Como na tela: são a notícia sobre uma linha já projetada, e é o que a confirma.
      parcelamentosAnteriores: previa.parcelamentosAnteriores ?? [],
      pagamentos: previa.pagamentos.map((linha) => ({
        chave: linha.chave,
        data: linha.data,
        descricao: linha.descricao,
        valor: linha.valor,
        fatura: opcoes.faturaDoPagamento ?? linha.faturaSugerida,
        acao: opcoes.acaoDoPagamento ?? linha.acaoSugerida,
      })),
      lancamentosARemover: opcoes.aRemover ?? [],
      divergenciaAceita: opcoes.divergenciaAceita ?? true,
      excedenteAceito: opcoes.excedenteAceito ?? true,
    },
  });
}

describe('prévia da importação', () => {
  it('lê o arquivo sem gravar nada', async () => {
    const resposta = await analisar('nubank-agosto.csv');

    expect(resposta.statusCode).toBe(200);
    // A tela de classificação existe justamente para a pessoa decidir antes de gravar.
    expect(await app.prisma.invoiceEntry.count()).toBe(0);
    expect(await app.prisma.invoice.count()).toBe(0);
  });

  it('separa lançamentos avulsos de parcelamentos', async () => {
    const previa = (await analisar('nubank-agosto.csv')).json();

    expect(previa.lancamentos.map((l: LinhaDaPrevia) => l.descricao)).not.toContain(
      'Farmacia Popular - 3/10',
    );
    expect(previa.novosParcelamentos).toHaveLength(1);
    expect(previa.novosParcelamentos[0]).toMatchObject({ parcelaNumero: 3, parcelaTotal: 10 });
  });

  it('lista os meses das parcelas que serão criadas', async () => {
    const previa = (await analisar('nubank-agosto.csv')).json();

    // Da parcela 3 até a 10 são oito parcelas, a atual mais sete.
    expect(previa.novosParcelamentos[0].mesesDasParcelas).toHaveLength(8);
    expect(previa.novosParcelamentos[0].mesesDasParcelas[0]).toBe('2026-08');
    expect(previa.novosParcelamentos[0].mesesDasParcelas[7]).toBe('2027-03');
  });

  it('põe toda linha na fatura do mês escolhido, inclusive as compras de antes do fechamento', async () => {
    const previa = (await analisar('nubank-agosto.csv')).json();

    // O arquivo tem uma compra de 30/07, e o cartão fecha dia 25. Ela está no extrato de
    // agosto justamente porque caiu na fatura de agosto: recalcular pela data da compra a
    // mandaria para julho, e o sistema estaria discordando do extrato que importa.
    expect(previa.lancamentos.map((l: LinhaDaPrevia) => l.descricao)).toContain('Posto Beira Rio');

    for (const linha of previa.lancamentos) {
      expect(linha.faturaSugerida).toBe('2026-08');
    }
    expect(previa.faturaSugerida).toBe('2026-08');
  });

  it('segue o mês escolhido, e não o das datas do arquivo', async () => {
    // O mesmo arquivo de agosto, importado como setembro: quem manda é a escolha da tela.
    const previa = (await analisar('nubank-agosto.csv', cookie, cartaoId, '2026-09')).json();

    expect(previa.faturaSugerida).toBe('2026-09');
    for (const linha of previa.lancamentos) {
      expect(linha.faturaSugerida).toBe('2026-09');
    }
    // As parcelas futuras acompanham: a projeção parte da fatura em que a compra entrou.
    expect(previa.novosParcelamentos[0].mesesDasParcelas[0]).toBe('2026-09');
  });

  it('recusa cartão de outra pessoa', async () => {
    await criarUsuario(app, { email: 'bruno@exemplo.com' });
    const bruno = await logar(app, 'bruno@exemplo.com');

    expect((await analisar('nubank-agosto.csv', bruno)).statusCode).toBe(404);
  });
});

describe('confirmação da importação', () => {
  it('grava os lançamentos e cria a fatura', async () => {
    const previa = (await analisar('nubank-agosto.csv')).json();
    const resposta = await confirmar(previa, { mesSelecionado: '2026-08' });

    expect(resposta.statusCode).toBe(201);
    expect(resposta.json().lancamentosInseridos).toBeGreaterThan(0);

    const fatura = await app.prisma.invoice.findFirstOrThrow({
      where: { referenceMonth: '2026-08' },
    });
    // A data de fechamento vem do dia configurado no cartão.
    // O cartão fecha dia 25 e vence dia 5. O mês de referência é o do **vencimento**, então a
    // fatura de agosto vence em 05/08 e fechou em 25/07 — o fechamento vem antes, nunca
    // depois.
    expect(fatura.closingDate.toISOString().slice(0, 10)).toBe('2026-07-25');
    expect(fatura.dueDate.toISOString().slice(0, 10)).toBe('2026-08-05');
  });

  it('gera as parcelas futuras nas faturas seguintes', async () => {
    const previa = (await analisar('nubank-agosto.csv')).json();
    await confirmar(previa, { mesSelecionado: '2026-08' });

    const parcelas = await app.prisma.invoiceEntry.findMany({
      where: { installmentId: { not: null } },
      include: { invoice: true },
      orderBy: { installmentNumber: 'asc' },
    });

    // O compromisso inteiro aparece nos próximos meses em vez de surgir como surpresa a
    // cada fatura.
    expect(parcelas).toHaveLength(8);
    expect(parcelas[0]!.projected).toBe(false);
    expect(parcelas[1]!.projected).toBe(true);
    expect(parcelas.map((p) => p.invoice.referenceMonth.trim())).toEqual([
      '2026-08',
      '2026-09',
      '2026-10',
      '2026-11',
      '2026-12',
      '2027-01',
      '2027-02',
      '2027-03',
    ]);
  });

  it('alerta antes de gravar quando a pessoa manda uma linha para outra fatura', async () => {
    const previa = (await analisar('nubank-agosto.csv')).json();

    // A troca é feita na tela, linha a linha. É a única forma de divergir agora: a prévia
    // devolve tudo no mês escolhido.
    const comTroca = {
      ...previa,
      lancamentos: previa.lancamentos.map((linha: LinhaDaPrevia, indice: number) =>
        indice === 0 ? { ...linha, faturaSugerida: '2026-07' } : linha,
      ),
    };

    const recusada = await confirmar(comTroca, {
      mesSelecionado: '2026-08',
      divergenciaAceita: false,
    });

    // Mandar um lançamento para outro mês é decisão de peso, e sem o aviso o erro só
    // apareceria quando o total da fatura não batesse com o do banco.
    expect(recusada.statusCode).toBe(422);
    expect(recusada.json().mensagem).toContain('2026-07');
    expect(await app.prisma.invoiceEntry.count()).toBe(0);

    const aceita = await confirmar(comTroca, {
      mesSelecionado: '2026-08',
      divergenciaAceita: true,
    });
    expect(aceita.statusCode).toBe(201);
  });

  it('não inventa divergência com compras feitas antes do fechamento', async () => {
    // O arquivo de agosto traz compras de 30 e 31 de julho: elas estão nele porque caíram
    // na fatura de agosto. Recalcular pela data da compra as mandaria para julho, e o
    // sistema avisaria de uma divergência que ele mesmo criou.
    const previa = (await analisar('nubank-agosto.csv')).json();

    const resposta = await confirmar(previa, {
      mesSelecionado: '2026-08',
      divergenciaAceita: false,
    });

    expect(resposta.statusCode).toBe(201);
  });

  it('classifica o responsável e gera o a receber', async () => {
    const bruno = await app.inject({
      method: 'POST',
      url: '/pessoas',
      headers: { cookie },
      payload: { nome: 'Bruno' },
    });

    const previa = (await analisar('nubank-agosto.csv')).json();

    await confirmar(previa, {
      mesSelecionado: '2026-08',
      responsaveis: { 'Mercado Sao Joao': bruno.json().id },
    });

    const aReceber = await app.prisma.obligation.findFirstOrThrow({
      where: { originType: 'CARD_ENTRY' },
    });

    expect(aReceber.debtorId).toBe(bruno.json().id);
    expect(aReceber.amount.toString()).toBe('120.5');
  });

  it('recusa responsável que não é do cadastro', async () => {
    await criarUsuario(app, { email: 'bruno@exemplo.com' });
    const bruno = await logar(app, 'bruno@exemplo.com');
    const pessoaDoBruno = await app.inject({
      method: 'POST',
      url: '/pessoas',
      headers: { cookie: bruno },
      payload: { nome: 'Carla' },
    });

    const previa = (await analisar('nubank-agosto.csv')).json();

    const resposta = await confirmar(previa, {
      mesSelecionado: '2026-08',
      responsaveis: { 'Mercado Sao Joao': pessoaDoBruno.json().id },
    });

    expect(resposta.statusCode).toBe(422);
  });

  it('continua idempotente: reimportar o mesmo arquivo não duplica', async () => {
    const previa = (await analisar('nubank-agosto.csv')).json();

    await confirmar(previa, { mesSelecionado: '2026-08' });
    const total = await app.prisma.invoiceEntry.count();

    const segunda = (await analisar('nubank-agosto.csv')).json();
    await confirmar(segunda, { mesSelecionado: '2026-08' });

    expect(await app.prisma.invoiceEntry.count()).toBe(total);
  });
});

describe('importação de OFX', () => {
  it('grava o OFX como gravaria o CSV do mesmo extrato', async () => {
    const previa = (await analisar('nubank-agosto.ofx')).json();

    expect(previa.lancamentos).toHaveLength(5);
    expect(previa.novosParcelamentos[0]).toMatchObject({
      descricao: 'Farmacia Popular - 3/10',
      valor: '89.90',
    });

    expect((await confirmar(previa, { mesSelecionado: '2026-08' })).statusCode).toBe(201);
    // Compra positiva e estorno negativo, como no CSV: o sinal do OFX é o contrário.
    const fatura = await app.prisma.invoice.findFirstOrThrow({
      where: { referenceMonth: '2026-08' },
    });
    const valores = (
      await app.prisma.invoiceEntry.findMany({ where: { invoiceId: fatura.id } })
    ).map((linha) => linha.amount.toString());

    expect(valores).toEqual(expect.arrayContaining(['120.5', '-45', '89.9']));
  });

  it('não duplica ao importar o CSV depois do OFX do mesmo mês', async () => {
    // A mesma compra gera o mesmo hash nos dois formatos. Sem isso, quem alterna entre o
    // OFX e o CSV do banco teria cada gasto lançado duas vezes.
    await confirmar((await analisar('nubank-agosto.ofx')).json(), { mesSelecionado: '2026-08' });
    const total = await app.prisma.invoiceEntry.count();

    const doCsv = (await analisar('nubank-agosto.csv')).json();

    expect(doCsv.lancamentos).toHaveLength(0);
    expect(doCsv.novosParcelamentos).toHaveLength(0);

    await confirmar(doCsv, { mesSelecionado: '2026-08' });
    expect(await app.prisma.invoiceEntry.count()).toBe(total);
  });
});

describe('parcelamento já conhecido', () => {
  it('reconhece no mês seguinte e não lança de novo', async () => {
    const agosto = (await analisar('nubank-agosto.csv')).json();
    await confirmar(agosto, { mesSelecionado: '2026-08' });

    const setembro = (await analisar('nubank-setembro.csv')).json();

    // A parcela 4/10 já foi projetada em agosto: aparece como "parcelamento anterior"
    // para a pessoa entender por que não está sendo lançada.
    expect(setembro.parcelamentosAnteriores).toHaveLength(1);
    expect(setembro.parcelamentosAnteriores[0]).toMatchObject({
      parcelaNumero: 4,
      parcelaTotal: 10,
      faturaDaParcela: '2026-09',
    });

    // A compra nova de setembro é um parcelamento novo.
    expect(setembro.novosParcelamentos).toHaveLength(1);
    expect(setembro.novosParcelamentos[0].descricao).toContain('Livraria');
  });

  it('não duplica a parcela ao confirmar o mês seguinte', async () => {
    const agosto = (await analisar('nubank-agosto.csv')).json();
    await confirmar(agosto, { mesSelecionado: '2026-08' });

    const antes = await app.prisma.invoiceEntry.count({
      where: { description: { contains: 'Farmacia' } },
    });

    const setembro = (await analisar('nubank-setembro.csv')).json();
    await confirmar(setembro, { mesSelecionado: '2026-09' });

    expect(
      await app.prisma.invoiceEntry.count({ where: { description: { contains: 'Farmacia' } } }),
    ).toBe(antes);
  });
});

describe('tela de parcelamentos', () => {
  it('traz o cartão, o mês de cada parcela e o quanto falta', async () => {
    const previa = (await analisar('nubank-agosto.csv')).json();
    await confirmar(previa, { mesSelecionado: '2026-08' });

    const lista = await app.inject({
      method: 'GET',
      url: '/parcelamentos',
      headers: { cookie },
    });

    const parcelamento = lista.json()[0];

    expect(parcelamento.cartao).toBe('Nubank');
    expect(parcelamento.quantidadeDeParcelas).toBe(10);
    expect(parcelamento.parcelas).toHaveLength(8);
    expect(parcelamento.parcelas[0].fatura).toBe('2026-08');
    // A compra entrou no sistema na 3ª parcela: a 1ª e a 2ª foram pagas antes, fora do
    // sistema. A 3ª veio no extrato — é a atual —, mas a fatura dela não foi paga ainda.
    expect(parcelamento.parcelas[0].numero).toBe(3);
    expect(parcelamento.parcelaAtual).toBe(3);
    expect(parcelamento.parcelasPagas).toBe(2);
    expect(parcelamento.restante).toBe((Number(parcelamento.valorDaParcela) * 8).toFixed(2));
  });

  it('troca o responsável de todas as parcelas de uma vez', async () => {
    const bruno = await app.inject({
      method: 'POST',
      url: '/pessoas',
      headers: { cookie },
      payload: { nome: 'Bruno' },
    });

    const previa = (await analisar('nubank-agosto.csv')).json();
    await confirmar(previa, { mesSelecionado: '2026-08' });

    const lista = await app.inject({ method: 'GET', url: '/parcelamentos', headers: { cookie } });
    const id = lista.json()[0].id;

    const resposta = await app.inject({
      method: 'PATCH',
      url: `/parcelamentos/${id}`,
      headers: { cookie },
      payload: { responsavelPessoaId: bruno.json().id },
    });

    expect(resposta.statusCode).toBe(200);

    // Se a compra era do Bruno, todas as doze são dele — inclusive as que ainda não venceram.
    // Cada parcela ganha uma cota do valor cheio: o responsável do parcelamento é dono da
    // parcela inteira.
    const parcelas = await app.prisma.invoiceEntry.findMany({
      where: { installmentId: id },
      include: { cotas: true },
    });
    expect(
      parcelas.every((p) => p.cotas.length === 1 && p.cotas[0]!.personId === bruno.json().id),
    ).toBe(true);

    expect(await app.prisma.obligation.count({ where: { originType: 'CARD_ENTRY' } })).toBe(8);
  });

  it('excluir remove só as parcelas que ainda não vieram de extrato', async () => {
    const previa = (await analisar('nubank-agosto.csv')).json();
    await confirmar(previa, { mesSelecionado: '2026-08' });

    const lista = await app.inject({ method: 'GET', url: '/parcelamentos', headers: { cookie } });
    const id = lista.json()[0].id;

    const resposta = await app.inject({
      method: 'DELETE',
      url: `/parcelamentos/${id}`,
      headers: { cookie },
    });

    expect(resposta.json().parcelasRemovidas).toBe(7);
    // A parcela de agosto veio do banco: é fato consumado e apagá-la mudaria o total
    // daquela fatura.
    expect(
      await app.prisma.invoiceEntry.count({ where: { description: { contains: 'Farmacia' } } }),
    ).toBe(1);
  });

  it('não enxerga parcelamento de outra pessoa', async () => {
    const previa = (await analisar('nubank-agosto.csv')).json();
    await confirmar(previa, { mesSelecionado: '2026-08' });

    await criarUsuario(app, { email: 'bruno@exemplo.com' });
    const bruno = await logar(app, 'bruno@exemplo.com');

    const lista = await app.inject({
      method: 'GET',
      url: '/parcelamentos',
      headers: { cookie: bruno },
    });

    expect(lista.json()).toHaveLength(0);
  });
});

describe('o que já foi importado', () => {
  it('não colapsa duas compras iguais no mesmo dia', async () => {
    const previa = (await analisar('nubank-agosto.csv')).json();
    await confirmar(previa, { mesSelecionado: '2026-08' });

    // Dois cafés de R$ 12 no mesmo dia são duas despesas reais. Com a ocorrência fixa em
    // zero na gravação, as duas linhas tinham a mesma chave e o `skipDuplicates`
    // descartava a segunda em silêncio — a pessoa perdia uma despesa.
    const cafes = await app.prisma.invoiceEntry.count({
      where: { description: { contains: 'Cafe' } },
    });

    expect(cafes).toBe(2);
  });

  it('separa na prévia o que já está na fatura', async () => {
    const primeira = (await analisar('nubank-agosto.csv')).json();
    expect(primeira.lancamentosConhecidos).toHaveLength(0);

    await confirmar(primeira, { mesSelecionado: '2026-08' });

    const segunda = (await analisar('nubank-agosto.csv')).json();

    // A seção fechada de "já importados" só é honesta se usar o mesmo critério da
    // gravação: qualquer outro faria a tela prometer uma coisa e o banco fazer outra.
    expect(segunda.lancamentos).toHaveLength(0);
    expect(segunda.lancamentosConhecidos).toHaveLength(primeira.lancamentos.length);
  });

  it('continua contando os já existentes ao reimportar', async () => {
    const primeira = (await analisar('nubank-agosto.csv')).json();
    await confirmar(primeira, { mesSelecionado: '2026-08' });

    const segunda = (await analisar('nubank-agosto.csv')).json();
    const resposta = await confirmar(segunda, { mesSelecionado: '2026-08' });

    expect(resposta.json().lancamentosInseridos).toBe(0);
    expect(resposta.json().lancamentosIgnorados).toBe(primeira.lancamentos.length);
  });
});

describe('categoria do lançamento', () => {
  async function criarCategoria(nome: string) {
    const resposta = await app.inject({
      method: 'POST',
      url: '/categorias',
      headers: { cookie },
      payload: { nome },
    });

    return resposta.json().id as string;
  }

  it('grava a categoria escolhida no lançamento', async () => {
    const mercado = await criarCategoria('Mercado');
    const previa = (await analisar('nubank-agosto.csv')).json();

    await confirmar(previa, {
      mesSelecionado: '2026-08',
      categorias: { 'Mercado Sao Joao': mercado },
    });

    const lancamento = await app.prisma.invoiceEntry.findFirstOrThrow({
      where: { description: 'Mercado Sao Joao' },
    });

    expect(lancamento.categoryId).toBe(mercado);
  });

  it('sugere na próxima importação o que já foi classificado', async () => {
    const mercado = await criarCategoria('Mercado');
    const agosto = (await analisar('nubank-agosto.csv')).json();

    await confirmar(agosto, {
      mesSelecionado: '2026-08',
      categorias: { 'Mercado Sao Joao': mercado },
    });

    // O mesmo extrato mandado para outro mês: as linhas são novas (a fatura é outra) e o
    // "Mercado Sao Joao" volta a aparecer, agora com a categoria já decidida.
    const setembro = (await analisar('nubank-agosto.csv', cookie, cartaoId, '2026-09')).json();
    const sugerido = [...setembro.lancamentos, ...setembro.lancamentosConhecidos].find(
      (linha: LinhaDaPrevia) => linha.descricao.includes('Mercado'),
    );

    // Quem classificou "Mercado" uma vez não deveria decidir de novo todo mês.
    expect(sugerido?.categoriaSugerida).toBe(mercado);
  });

  it('leva a categoria para o repasse do gasto de terceiro', async () => {
    const mercado = await criarCategoria('Mercado');
    const pessoa = await app.inject({
      method: 'POST',
      url: '/pessoas',
      headers: { cookie },
      payload: { nome: 'Bruno' },
    });

    const previa = (await analisar('nubank-agosto.csv')).json();

    await confirmar(previa, {
      mesSelecionado: '2026-08',
      responsaveis: { 'Mercado Sao Joao': pessoa.json().id },
      categorias: { 'Mercado Sao Joao': mercado },
    });

    const repasse = await app.prisma.obligation.findFirstOrThrow({
      where: { originType: 'CARD_ENTRY' },
    });

    // É o mesmo gasto visto do outro lado; classificar duas vezes só cria divergência.
    expect(repasse.categoryId).toBe(mercado);
  });

  it('recusa categoria de outra pessoa', async () => {
    await criarUsuario(app, { email: 'bruno@exemplo.com' });
    const cookieDoBruno = await logar(app, 'bruno@exemplo.com');

    const alheia = await app.inject({
      method: 'POST',
      url: '/categorias',
      headers: { cookie: cookieDoBruno },
      payload: { nome: 'Lazer' },
    });

    const previa = (await analisar('nubank-agosto.csv')).json();
    const resposta = await confirmar(previa, {
      mesSelecionado: '2026-08',
      categorias: { 'Mercado Sao Joao': alheia.json().id },
    });

    expect(resposta.statusCode).toBe(422);
    expect(await app.prisma.invoiceEntry.count()).toBe(0);
  });

  it('troca a categoria depois da importação', async () => {
    const mercado = await criarCategoria('Mercado');
    const farmacia = await criarCategoria('Farmácia');
    const previa = (await analisar('nubank-agosto.csv')).json();

    await confirmar(previa, {
      mesSelecionado: '2026-08',
      categorias: { 'Mercado Sao Joao': mercado },
    });

    const lancamento = await app.prisma.invoiceEntry.findFirstOrThrow({
      where: { description: 'Mercado Sao Joao' },
    });

    const resposta = await app.inject({
      method: 'PATCH',
      url: `/lancamentos/${lancamento.id}/categoria`,
      headers: { cookie },
      payload: { categoriaId: farmacia },
    });

    expect(resposta.statusCode).toBe(200);

    const atualizado = await app.prisma.invoiceEntry.findUniqueOrThrow({
      where: { id: lancamento.id },
    });
    expect(atualizado.categoryId).toBe(farmacia);
  });

  it('desclassifica quando a categoria vem nula', async () => {
    const mercado = await criarCategoria('Mercado');
    const previa = (await analisar('nubank-agosto.csv')).json();

    await confirmar(previa, {
      mesSelecionado: '2026-08',
      categorias: { 'Mercado Sao Joao': mercado },
    });

    const lancamento = await app.prisma.invoiceEntry.findFirstOrThrow({
      where: { description: 'Mercado Sao Joao' },
    });

    await app.inject({
      method: 'PATCH',
      url: `/lancamentos/${lancamento.id}/categoria`,
      headers: { cookie },
      payload: { categoriaId: null },
    });

    const atualizado = await app.prisma.invoiceEntry.findUniqueOrThrow({
      where: { id: lancamento.id },
    });
    expect(atualizado.categoryId).toBeNull();
  });

  it('recusa reclassificar para categoria de outro usuário', async () => {
    await criarUsuario(app, { email: 'bruno@exemplo.com' });
    const cookieDoBruno = await logar(app, 'bruno@exemplo.com');
    const alheia = await app.inject({
      method: 'POST',
      url: '/categorias',
      headers: { cookie: cookieDoBruno },
      payload: { nome: 'Lazer' },
    });

    const previa = (await analisar('nubank-agosto.csv')).json();
    await confirmar(previa, { mesSelecionado: '2026-08' });

    const lancamento = await app.prisma.invoiceEntry.findFirstOrThrow({
      where: { description: 'Mercado Sao Joao' },
    });

    const resposta = await app.inject({
      method: 'PATCH',
      url: `/lancamentos/${lancamento.id}/categoria`,
      headers: { cookie },
      payload: { categoriaId: alheia.json().id },
    });

    expect(resposta.statusCode).toBe(404);
  });
});

describe('rateio lançado já na classificação', () => {
  async function pessoa(nome: string) {
    const resposta = await app.inject({
      method: 'POST',
      url: '/pessoas',
      headers: { cookie },
      payload: { nome },
    });

    return resposta.json().id as string;
  }

  it('grava uma cota por pessoa e deixa o resto para você', async () => {
    const bruno = await pessoa('Bruno');
    const carla = await pessoa('Carla');
    const previa = (await analisar('bar-exemplo.csv')).json();

    const resposta = await confirmar(previa, {
      mesSelecionado: '2026-08',
      cotas: {
        '175.00': [
          { pessoaId: bruno, valor: '58.33' },
          { pessoaId: carla, valor: '58.33' },
        ],
      },
    });

    expect(resposta.statusCode).toBe(201);

    const lancamento = await app.prisma.invoiceEntry.findFirstOrThrow({
      where: { amount: '175' },
      include: { cotas: true },
    });

    // Duas cotas, e não três: a sua parte de R$ 58,34 continua sua, e ninguém deve a si mesmo.
    expect(lancamento.cotas.map((cota) => cota.amount.toString()).sort()).toEqual([
      '58.33',
      '58.33',
    ]);

    const obrigacoes = await app.prisma.obligation.findMany({
      where: { originType: 'CARD_ENTRY' },
    });
    expect(obrigacoes).toHaveLength(2);
  });

  it('tem precedência sobre o responsável único da mesma linha', async () => {
    const bruno = await pessoa('Bruno');
    const carla = await pessoa('Carla');
    const previa = (await analisar('bar-exemplo.csv')).json();

    await confirmar(previa, {
      mesSelecionado: '2026-08',
      responsaveis: { 'Bar Exemplo': bruno },
      cotas: { '175.00': [{ pessoaId: carla, valor: '175.00' }] },
    });

    const lancamento = await app.prisma.invoiceEntry.findFirstOrThrow({
      where: { amount: '175' },
      include: { cotas: true },
    });

    expect(lancamento.cotas).toHaveLength(1);
    expect(lancamento.cotas[0]!.personId).toBe(carla);
  });

  it('recusa cotas que somam mais que a compra', async () => {
    const bruno = await pessoa('Bruno');
    const previa = (await analisar('bar-exemplo.csv')).json();

    const resposta = await confirmar(previa, {
      mesSelecionado: '2026-08',
      cotas: { '175.00': [{ pessoaId: bruno, valor: '200.00' }] },
    });

    expect(resposta.statusCode).toBe(422);
    expect(await app.prisma.invoiceEntry.count()).toBe(0);
  });

  it('recusa pessoa de outro dono no rateio', async () => {
    await criarUsuario(app, { email: 'bruno@exemplo.com' });
    const cookieDoBruno = await logar(app, 'bruno@exemplo.com');
    const alheia = await app.inject({
      method: 'POST',
      url: '/pessoas',
      headers: { cookie: cookieDoBruno },
      payload: { nome: 'Fulano' },
    });

    const previa = (await analisar('bar-exemplo.csv')).json();
    const resposta = await confirmar(previa, {
      mesSelecionado: '2026-08',
      cotas: { '175.00': [{ pessoaId: alheia.json().id, valor: '50.00' }] },
    });

    expect(resposta.statusCode).toBe(422);
    expect(await app.prisma.invoiceEntry.count()).toBe(0);
  });
});

describe('excluir a importação', () => {
  function excluir(importacaoId: string) {
    return app.inject({
      method: 'DELETE',
      url: `/cartoes/${cartaoId}/importacoes/${importacaoId}`,
      headers: { cookie },
    });
  }

  it('apaga os lançamentos, as parcelas projetadas e o parcelamento', async () => {
    const previa = (await analisar('nubank-agosto.csv')).json();
    const importacao = (await confirmar(previa, { mesSelecionado: '2026-08' })).json();

    expect(await app.prisma.invoiceEntry.count()).toBeGreaterThan(0);

    const resposta = await excluir(importacao.importacaoId);

    expect(resposta.statusCode).toBe(200);
    expect(await app.prisma.invoiceEntry.count()).toBe(0);
    // Parcelamento sem parcela é compra fantasma na tela de parcelamentos.
    expect(await app.prisma.installment.count()).toBe(0);
    expect(await app.prisma.importBatch.count()).toBe(0);
  });

  it('remove as faturas que ficaram sem nada', async () => {
    const previa = (await analisar('nubank-agosto.csv')).json();
    const importacao = (await confirmar(previa, { mesSelecionado: '2026-08' })).json();

    await excluir(importacao.importacaoId);

    expect(await app.prisma.invoice.count()).toBe(0);
    // A obrigação da fatura sai junto: uma dívida de R$ 0,00 no a pagar é resto da
    // importação desfeita, não histórico.
    expect(await app.prisma.obligation.count({ where: { originType: 'INVOICE' } })).toBe(0);
  });

  it('não leva junto o que outra importação criou', async () => {
    const agosto = (await analisar('nubank-agosto.csv')).json();
    const primeira = (await confirmar(agosto, { mesSelecionado: '2026-08' })).json();

    const setembro = (await analisar('nubank-setembro.csv', cookie, cartaoId, '2026-09')).json();
    await confirmar(setembro, { mesSelecionado: '2026-09' });

    // Tudo que a segunda importação criou, inclusive as parcelas que ela projetou nas
    // faturas seguintes — não só o que caiu na fatura de setembro.
    const daSegunda = await app.prisma.invoiceEntry.count({
      where: { importBatchId: { not: primeira.importacaoId } },
    });

    await excluir(primeira.importacaoId);

    // Quem errou o arquivo de agosto não deveria perder o de setembro junto.
    expect(await app.prisma.invoiceEntry.count()).toBe(daSegunda);
  });

  it('desfaz o pagamento e reabre a fatura anterior', async () => {
    const previa = (await analisar('brasileiro-com-pagamento.csv')).json();
    const importacao = (
      await confirmar(previa, { mesSelecionado: '2026-08', acaoDoPagamento: 'SALDO_ANTERIOR' })
    ).json();

    expect(await app.prisma.payment.count()).toBe(1);

    const resposta = await excluir(importacao.importacaoId);

    expect(resposta.json()).toMatchObject({ pagamentosRemovidos: 1 });
    expect(await app.prisma.payment.count()).toBe(0);
  });

  it('recusa quando o repasse já foi pago', async () => {
    const pessoa = await app.inject({
      method: 'POST',
      url: '/pessoas',
      headers: { cookie },
      payload: { nome: 'Bruno' },
    });

    const previa = (await analisar('nubank-agosto.csv')).json();
    const importacao = (
      await confirmar(previa, {
        mesSelecionado: '2026-08',
        responsaveis: { 'Mercado Sao Joao': pessoa.json().id },
      })
    ).json();

    const repasse = await app.prisma.obligation.findFirstOrThrow({
      where: { originType: 'CARD_ENTRY' },
    });

    await app.inject({
      method: 'POST',
      url: `/lancamentos/${repasse.id}/baixa`,
      headers: { cookie },
      payload: { dataDaBaixa: '2026-08-20', valorPago: '50.00' },
    });

    const resposta = await excluir(importacao.importacaoId);

    // Apagar o título sumiria com o registro de um dinheiro que trocou de mãos, e quem
    // pagou ficaria sem prova nenhuma.
    expect(resposta.statusCode).toBe(422);
    expect(await app.prisma.invoiceEntry.count()).toBeGreaterThan(0);
  });

  it('não exclui importação de outro cartão', async () => {
    const previa = (await analisar('nubank-agosto.csv')).json();
    const importacao = (await confirmar(previa, { mesSelecionado: '2026-08' })).json();

    const outro = await app.inject({
      method: 'POST',
      url: '/cartoes',
      headers: { cookie },
      payload: { nome: 'Outro', diaDeFechamento: 10, diaDeVencimento: 20 },
    });

    const resposta = await app.inject({
      method: 'DELETE',
      url: `/cartoes/${outro.json().id}/importacoes/${importacao.importacaoId}`,
      headers: { cookie },
    });

    expect(resposta.statusCode).toBe(404);
  });
});

describe('pagamento da fatura', () => {
  it('manda o pagamento para a fatura do mês anterior', async () => {
    const previa = (await analisar('brasileiro-com-pagamento.csv')).json();

    // O cartão só cobra depois de fechar o ciclo: o pagamento que aparece no extrato de
    // agosto quitou a fatura de julho. Mandá-lo para agosto quitava a fatura que está
    // sendo importada com o dinheiro do mês anterior.
    expect(previa.pagamentos[0].faturaSugerida).toBe('2026-07');
    expect(previa.pagamentos[0].faturaExiste).toBe(false);
    expect(previa.pagamentos[0].acaoSugerida).toBe('IGNORAR');
  });

  it('ignora o pagamento sem fatura anterior, sem criar fatura vazia', async () => {
    const previa = (await analisar('brasileiro-com-pagamento.csv')).json();
    const resposta = await confirmar(previa, { mesSelecionado: '2026-08' });

    expect(resposta.json().pagamentosIgnorados).toBe(1);
    expect(await app.prisma.payment.count()).toBe(0);

    // Fatura nasce de lançamento, nunca de pagamento. Criar aqui deixava para trás uma
    // fatura de R$ 0,00 no a pagar e o pagamento sumia logo depois, por não haver
    // obrigação a que se anexar.
    const julho = await app.prisma.invoice.findFirst({ where: { referenceMonth: '2026-07' } });
    expect(julho).toBeNull();
  });

  it('registra como saldo anterior quando a pessoa escolhe', async () => {
    const previa = (await analisar('brasileiro-com-pagamento.csv')).json();
    const resposta = await confirmar(previa, {
      mesSelecionado: '2026-08',
      acaoDoPagamento: 'SALDO_ANTERIOR',
    });

    expect(resposta.json().saldosAnterioresCriados).toBe(1);
    expect(resposta.json().pagamentosRegistrados).toBe(1);

    // A fatura que falta nasce e morre no mesmo instante: o único dado que temos dela é o
    // valor pago, e é isso que faz o dinheiro que saiu do banco aparecer em algum lugar.
    const julho = await app.prisma.invoice.findFirstOrThrow({
      where: { referenceMonth: '2026-07' },
      include: { entries: true },
    });

    expect(julho.status).toBe('PAID');
    expect(julho.entries).toHaveLength(1);
    expect(julho.entries[0]!.description).toBe('Saldo anterior (não importado)');
    expect(julho.entries[0]!.amount.toString()).toBe('500');
  });

  it('registra o pagamento na fatura anterior que existe e está em aberto', async () => {
    // Julho entra no sistema com R$ 249,40, o suficiente para o pagamento de R$ 500 ser
    // recusado por excesso — daí o `excedenteAceito`.
    const julho = (await analisar('nubank-agosto.csv', cookie, cartaoId, '2026-07')).json();
    await confirmar(julho, { mesSelecionado: '2026-07' });

    const agosto = (await analisar('brasileiro-com-pagamento.csv')).json();
    expect(agosto.pagamentos[0].faturaExiste).toBe(true);
    expect(agosto.pagamentos[0].acaoSugerida).toBe('REGISTRAR');

    const resposta = await confirmar(agosto, { mesSelecionado: '2026-08' });

    expect(resposta.json().pagamentosRegistrados).toBe(1);

    const pagamento = await app.prisma.payment.findFirstOrThrow();
    expect(pagamento.amount.toString()).toBe('500');
    expect(pagamento.paidAt.toISOString().slice(0, 10)).toBe('2026-08-10');
  });

  it('recusa pagamento maior que o saldo em aberto da fatura', async () => {
    const julho = (await analisar('nubank-agosto.csv', cookie, cartaoId, '2026-07')).json();
    await confirmar(julho, { mesSelecionado: '2026-07' });

    const agosto = (await analisar('brasileiro-com-pagamento.csv')).json();
    const resposta = await confirmar(agosto, {
      mesSelecionado: '2026-08',
      excedenteAceito: false,
    });

    // Pagar mais do que se deve é o sintoma de o pagamento ter ido para a fatura errada.
    // Antes disso passava calado: o excedente evaporava e a fatura virava paga.
    expect(resposta.statusCode).toBe(422);
    expect(resposta.json().mensagem).toContain('maior que o saldo em aberto');
    expect(await app.prisma.payment.count()).toBe(0);
  });

  it('não duplica o pagamento ao reimportar', async () => {
    const previa = (await analisar('brasileiro-com-pagamento.csv')).json();
    await confirmar(previa, { mesSelecionado: '2026-08', acaoDoPagamento: 'SALDO_ANTERIOR' });

    const segunda = (await analisar('brasileiro-com-pagamento.csv')).json();
    const resposta = await confirmar(segunda, { mesSelecionado: '2026-08' });

    // A segunda vez cai em "ignorar": a fatura de julho agora existe, mas está paga.
    expect(resposta.json().pagamentosIgnorados).toBe(1);
    expect(await app.prisma.payment.count()).toBe(1);
  });
});

describe('observação na linha da fatura', () => {
  it('grava a observação escolhida na importação', async () => {
    const previa = (await analisar('nubank-agosto.csv')).json();

    await confirmar(previa, {
      mesSelecionado: '2026-08',
      observacoes: { 'Mercado Sao Joao': 'Compra do mês' },
    });

    const lancamento = await app.prisma.invoiceEntry.findFirstOrThrow({
      where: { description: 'Mercado Sao Joao' },
    });

    expect(lancamento.note).toBe('Compra do mês');
  });

  it('escreve a observação depois, sem tocar na descrição', async () => {
    const previa = (await analisar('nubank-agosto.csv')).json();
    await confirmar(previa, { mesSelecionado: '2026-08' });

    const antes = await app.prisma.invoiceEntry.findFirstOrThrow({
      where: { description: 'Mercado Sao Joao' },
    });

    const resposta = await app.inject({
      method: 'PATCH',
      url: `/lancamentos/${antes.id}/observacao`,
      headers: { cookie },
      payload: { observacao: 'Foi churrasco' },
    });

    const depois = await app.prisma.invoiceEntry.findUniqueOrThrow({ where: { id: antes.id } });

    // A descrição entra no dedupeHash: reescrevê-la faria a reimportação do mesmo extrato
    // criar uma linha nova. Só a observação é editável.
    expect(resposta.statusCode).toBe(200);
    expect(depois.note).toBe('Foi churrasco');
    expect(depois.description).toBe(antes.description);
    expect(depois.dedupeHash).toBe(antes.dedupeHash);
  });

  it('a cota do rateio herda a observação da compra', async () => {
    const pessoa = await app.inject({
      method: 'POST',
      url: '/pessoas',
      headers: { cookie },
      payload: { nome: 'Bruno' },
    });

    const previa = (await analisar('nubank-agosto.csv')).json();
    await confirmar(previa, {
      mesSelecionado: '2026-08',
      responsaveis: { 'Mercado Sao Joao': pessoa.json().id },
    });

    const lancamento = await app.prisma.invoiceEntry.findFirstOrThrow({
      where: { description: 'Mercado Sao Joao' },
    });

    await app.inject({
      method: 'PATCH',
      url: `/lancamentos/${lancamento.id}/observacao`,
      headers: { cookie },
      payload: { observacao: 'Rachado com o Bruno' },
    });

    // A obrigação aponta para a **cota**, não para o lançamento: com N cotas por compra, o
    // id do lançamento não diria qual obrigação é de qual pessoa.
    const cota = await app.prisma.entryShare.findFirstOrThrow({
      where: { entryId: lancamento.id },
    });

    const repasse = await app.prisma.obligation.findFirstOrThrow({
      where: { originType: 'CARD_ENTRY', originId: cota.id },
    });

    // É o mesmo gasto visto do outro lado; escrever duas vezes só cria chance de divergir.
    expect(repasse.note).toBe('Rachado com o Bruno');
  });
});

describe('cabeçalho da fatura', () => {
  it('devolve o nome do cartão, para a tela saber de onde voltar', async () => {
    const previa = (await analisar('nubank-agosto.csv')).json();
    await confirmar(previa, { mesSelecionado: '2026-08' });

    const fatura = await app.prisma.invoice.findFirstOrThrow({
      where: { referenceMonth: '2026-08' },
    });

    const resposta = await app.inject({
      method: 'GET',
      url: `/faturas/${fatura.id}`,
      headers: { cookie },
    });

    expect(resposta.statusCode).toBe(200);
    // O nome do cartão é o que a tela de detalhe usa no voltar: sem ele o link não tem
    // destino quando a pessoa chega por link direto.
    expect(resposta.json()).toMatchObject({
      cartao: 'Nubank',
      cartaoId,
      mesDeReferencia: '2026-08',
    });
  });

  it('esconde a fatura de outro dono', async () => {
    const previa = (await analisar('nubank-agosto.csv')).json();
    await confirmar(previa, { mesSelecionado: '2026-08' });

    const fatura = await app.prisma.invoice.findFirstOrThrow({
      where: { referenceMonth: '2026-08' },
    });

    await criarUsuario(app, { email: 'bruno@exemplo.com', nome: 'Bruno' });
    const outro = await logar(app, 'bruno@exemplo.com');

    const resposta = await app.inject({
      method: 'GET',
      url: `/faturas/${fatura.id}`,
      headers: { cookie: outro },
    });

    // 404 e não 403: dizer "existe, mas não é sua" já revela que aquele id é de alguém.
    expect(resposta.statusCode).toBe(404);
  });
});

describe('fornecedor: apelido e sugestão por valor', () => {
  async function criarCategoria(nome: string) {
    const resposta = await app.inject({
      method: 'POST',
      url: '/categorias',
      headers: { cookie },
      payload: { nome },
    });

    return resposta.json().id as string;
  }

  function apelidar(descricao: string, apelido: string) {
    return app.inject({
      method: 'PUT',
      url: '/fornecedores',
      headers: { cookie },
      payload: { descricao, apelido },
    });
  }

  it('mostra o apelido na prévia sem esconder a descrição do banco', async () => {
    await apelidar('Mercado Sao Joao', 'Mercadinho');

    const previa = (await analisar('nubank-agosto.csv')).json();
    const linha = previa.lancamentos.find((l: LinhaDaPrevia) => l.descricao === 'Mercado Sao Joao');

    // As duas coisas juntas: o apelido é para ler, a descrição é para conferir com o
    // extrato do banco.
    expect(linha.apelido).toBe('Mercadinho');
    expect(linha.descricao).toBe('Mercado Sao Joao');
  });

  it('o apelido vale retroativamente, por fornecedor e não por linha', async () => {
    const previa = (await analisar('nubank-agosto.csv')).json();
    await confirmar(previa, { mesSelecionado: '2026-08' });

    await apelidar('Mercado Sao Joao', 'Mercadinho');

    const fatura = await app.prisma.invoice.findFirstOrThrow({
      where: { referenceMonth: '2026-08' },
    });

    const lancamentos = await app.inject({
      method: 'GET',
      url: `/faturas/${fatura.id}/lancamentos`,
      headers: { cookie },
    });

    const linha = lancamentos
      .json()
      .find((l: { descricao: string }) => l.descricao === 'Mercado Sao Joao');

    // Renomear depois arruma o que já estava lá: o apelido mora no fornecedor.
    expect(linha.apelido).toBe('Mercadinho');
  });

  it('ignora variação de espaço e caixa na descrição', async () => {
    await apelidar('  mercado   SAO joao ', 'Mercadinho');

    const previa = (await analisar('nubank-agosto.csv')).json();
    const linha = previa.lancamentos.find((l: LinhaDaPrevia) => l.descricao === 'Mercado Sao Joao');

    // O extrato varia o espaçamento entre exportações; dois critérios fariam a pessoa
    // renomear o mesmo lugar duas vezes.
    expect(linha.apelido).toBe('Mercadinho');
  });

  it('sugere a categoria da compra de valor parecido, e não a do valor distante', async () => {
    const refri = await criarCategoria('Refrigerante');
    const jantar = await criarCategoria('Jantar');

    const fatura = await app.prisma.invoice.create({
      data: {
        cardId: cartaoId,
        referenceMonth: '2026-07',
        closingDate: new Date('2026-07-25'),
        dueDate: new Date('2026-07-05'),
      },
    });

    // Duas compras no mesmo bar, com valores muito diferentes e categorias diferentes.
    for (const [valor, categoryId] of [
      ['10.00', refri],
      ['180.00', jantar],
    ] as const) {
      await app.prisma.invoiceEntry.create({
        data: {
          invoiceId: fatura.id,
          date: new Date('2026-07-10'),
          description: 'Bar Exemplo',
          amount: valor,
          categoryId,
          dedupeHash: `anterior-${valor}`,
        },
      });
    }

    const previa = (await analisar('bar-exemplo.csv')).json();
    const porValor = Object.fromEntries(
      previa.lancamentos.map((l: LinhaDaPrevia & { categoriaSugerida: string | null }) => [
        l.valor,
        l.categoriaSugerida,
      ]),
    );

    // No mesmo lugar, R$ 11 é o refrigerante de sempre e R$ 175 é o jantar. Uma sugestão
    // só por descrição daria a mesma categoria às duas, e a pessoa desmarcaria uma delas —
    // sugestão que se desmarca é pior que nenhuma.
    expect(porValor['11.00']).toBe(refri);
    expect(porValor['175.00']).toBe(jantar);
  });

  it('marca a sugestão que veio do valor parecido', async () => {
    const refri = await criarCategoria('Refrigerante');

    const fatura = await app.prisma.invoice.create({
      data: {
        cardId: cartaoId,
        referenceMonth: '2026-07',
        closingDate: new Date('2026-07-25'),
        dueDate: new Date('2026-07-05'),
      },
    });

    await app.prisma.invoiceEntry.create({
      data: {
        invoiceId: fatura.id,
        date: new Date('2026-07-10'),
        description: 'Bar Exemplo',
        amount: '10.00',
        categoryId: refri,
        dedupeHash: 'anterior-10',
      },
    });

    const previa = (await analisar('bar-exemplo.csv')).json();
    const proxima = previa.lancamentos.find((l: LinhaDaPrevia) => l.valor === '11.00');
    const distante = previa.lancamentos.find((l: LinhaDaPrevia) => l.valor === '175.00');

    // A tela diz de onde a sugestão veio: sem isso, uma categoria já marcada parece decisão
    // do sistema e a pessoa não sabe se pode discordar.
    expect(proxima.porValorParecido).toBe(true);
    expect(distante.porValorParecido).toBe(false);
    expect(distante.categoriaSugerida).toBeNull();
  });

  it('a categoria padrão do fornecedor vale quando nenhum valor casa', async () => {
    const lazer = await criarCategoria('Lazer');

    await app.inject({
      method: 'PUT',
      url: '/fornecedores',
      headers: { cookie },
      payload: { descricao: 'Bar Exemplo', apelido: 'Bar do Zé', categoriaId: lazer },
    });

    const previa = (await analisar('bar-exemplo.csv')).json();

    // Sem compra anterior de valor parecido, vale o que a pessoa disse que aquele lugar é.
    for (const linha of previa.lancamentos) {
      expect(linha.categoriaSugerida).toBe(lazer);
      expect(linha.apelido).toBe('Bar do Zé');
      expect(linha.porValorParecido).toBe(false);
    }
  });
});

describe('rateio de uma compra da fatura', () => {
  async function pessoa(nome: string) {
    const resposta = await app.inject({
      method: 'POST',
      url: '/pessoas',
      headers: { cookie },
      payload: { nome },
    });

    return resposta.json().id as string;
  }

  async function importar() {
    const previa = (await analisar('bar-exemplo.csv')).json();
    await confirmar(previa, { mesSelecionado: '2026-08' });

    const lancamento = await app.prisma.invoiceEntry.findFirstOrThrow({
      where: { amount: '175' },
    });

    return lancamento.id;
  }

  function ratear(lancamentoId: string, corpo: Record<string, unknown>) {
    return app.inject({
      method: 'PUT',
      url: `/lancamentos/${lancamentoId}/rateio`,
      headers: { cookie },
      payload: corpo,
    });
  }

  it('divide igual entre voce e os outros, e a sua parte nao vira cobranca', async () => {
    const bruno = await pessoa('Bruno');
    const carla = await pessoa('Carla');
    const id = await importar();

    const resposta = await ratear(id, {
      modo: 'IGUAL',
      pessoaIds: [bruno, carla],
      incluirVoce: true,
    });

    expect(resposta.statusCode).toBe(200);

    const cotas = await app.prisma.entryShare.findMany({ where: { entryId: id } });
    const obrigacoes = await app.prisma.obligation.findMany({
      where: { originType: 'CARD_ENTRY' },
    });

    // R$ 175 entre tres: 58,34 + 58,33 + 58,33. Duas cotas, porque ninguem deve a si mesmo.
    expect(cotas.map((c) => c.amount.toString()).sort()).toEqual(['58.33', '58.34']);
    expect(obrigacoes).toHaveLength(2);
    expect(somaDasObrigacoes(obrigacoes)).toBe('116.67');
  });

  it('divide entre os outros quando a compra nao e sua', async () => {
    const bruno = await pessoa('Bruno');
    const carla = await pessoa('Carla');
    const id = await importar();

    await ratear(id, { modo: 'IGUAL', pessoaIds: [bruno, carla], incluirVoce: false });

    const cotas = await app.prisma.entryShare.findMany({ where: { entryId: id } });

    // O presente comprado pelos dois: a compra inteira e deles.
    expect(somarValores(cotas)).toBe('175.00');
  });

  it('aceita valores digitados e deixa o resto para voce', async () => {
    const bruno = await pessoa('Bruno');
    const id = await importar();

    await ratear(id, { modo: 'VALORES', cotas: [{ pessoaId: bruno, valor: '40.00' }] });

    const cotas = await app.prisma.entryShare.findMany({ where: { entryId: id } });

    expect(cotas).toHaveLength(1);
    expect(cotas[0]!.amount.toString()).toBe('40');
  });

  it('recusa cobrar dos outros mais do que a compra', async () => {
    const bruno = await pessoa('Bruno');
    const id = await importar();

    const resposta = await ratear(id, {
      modo: 'VALORES',
      cotas: [{ pessoaId: bruno, valor: '200.00' }],
    });

    // Cobrar R$ 200 de uma compra de R$ 175 inventaria dinheiro: o excedente nao existe.
    expect(resposta.statusCode).toBe(422);
    expect(await app.prisma.entryShare.count()).toBe(0);
  });

  it('desfaz o rateio com a lista vazia, cancelando as cobrancas', async () => {
    const bruno = await pessoa('Bruno');
    const id = await importar();

    await ratear(id, { modo: 'IGUAL', pessoaIds: [bruno], incluirVoce: false });
    await ratear(id, { modo: 'IGUAL', pessoaIds: [] });

    const obrigacoes = await app.prisma.obligation.findMany({
      where: { originType: 'CARD_ENTRY' },
    });

    // A cota sai, mas a cobranca fica **cancelada** em vez de apagada: se ja houve pagamento
    // parcial, apagar sumiria com o registro de um dinheiro que trocou de maos.
    expect(await app.prisma.entryShare.count({ where: { entryId: id } })).toBe(0);
    expect(obrigacoes).toHaveLength(1);
    expect(obrigacoes[0]!.status).toBe('CANCELLED');
  });

  it('ajusta a cobranca quando a cota muda de valor', async () => {
    const bruno = await pessoa('Bruno');
    const id = await importar();

    await ratear(id, { modo: 'VALORES', cotas: [{ pessoaId: bruno, valor: '100.00' }] });
    await ratear(id, { modo: 'VALORES', cotas: [{ pessoaId: bruno, valor: '30.00' }] });

    const obrigacoes = await app.prisma.obligation.findMany({
      where: { originType: 'CARD_ENTRY', status: { not: 'CANCELLED' } },
    });

    // Uma cobranca por pessoa, atualizada: uma segunda dobraria o que o Bruno deve.
    expect(obrigacoes).toHaveLength(1);
    expect(obrigacoes[0]!.amount.toString()).toBe('30');
  });

  it('recusa a mesma pessoa duas vezes', async () => {
    const bruno = await pessoa('Bruno');
    const id = await importar();

    const resposta = await ratear(id, {
      modo: 'VALORES',
      cotas: [
        { pessoaId: bruno, valor: '10.00' },
        { pessoaId: bruno, valor: '20.00' },
      ],
    });

    expect(resposta.statusCode).toBe(422);
  });

  it('recusa ratear estorno', async () => {
    const bruno = await pessoa('Bruno');
    const previa = (await analisar('nubank-agosto.csv')).json();
    await confirmar(previa, { mesSelecionado: '2026-08' });

    const estorno = await app.prisma.invoiceEntry.findFirstOrThrow({
      where: { description: { contains: 'Estorno' } },
    });

    const resposta = await ratear(estorno.id, { modo: 'IGUAL', pessoaIds: [bruno] });

    // Estorno e credito, nao gasto: ratear um valor negativo criaria cobrancas invertidas.
    expect(resposta.statusCode).toBe(422);
  });

  it('recusa pessoa que nao e da sua agenda', async () => {
    await criarUsuario(app, { email: 'zeca@exemplo.com' });
    const cookieDoZeca = await logar(app, 'zeca@exemplo.com');

    const dele = await app.inject({
      method: 'POST',
      url: '/pessoas',
      headers: { cookie: cookieDoZeca },
      payload: { nome: 'Amigo do Zeca' },
    });

    const id = await importar();
    const resposta = await ratear(id, { modo: 'IGUAL', pessoaIds: [dele.json().id] });

    expect(resposta.statusCode).toBe(404);
  });
});

describe('excluir uma linha da fatura', () => {
  /** Importa o fixture de duas linhas e devolve o id da de R$ 175. */
  async function importar() {
    const previa = (await analisar('bar-exemplo.csv')).json();
    await confirmar(previa, { mesSelecionado: '2026-08' });

    const lancamento = await app.prisma.invoiceEntry.findFirstOrThrow({
      where: { amount: '175' },
    });

    return lancamento.id;
  }

  async function pessoa(nome: string) {
    const resposta = await app.inject({
      method: 'POST',
      url: '/pessoas',
      headers: { cookie },
      payload: { nome },
    });

    return resposta.json().id as string;
  }

  function excluir(lancamentoId: string, cookieDoUsuario = cookie) {
    return app.inject({
      method: 'DELETE',
      url: `/faturas/lancamentos/${lancamentoId}`,
      headers: { cookie: cookieDoUsuario },
    });
  }

  it('apaga a linha e recalcula o total da fatura', async () => {
    const id = await importar();

    const resposta = await excluir(id);

    expect(resposta.statusCode).toBe(200);
    expect(await app.prisma.invoiceEntry.count()).toBe(1);

    // As duas linhas somavam R$ 186; sem a de R$ 175 a fatura precisa cobrar só as outras,
    // senão continuaria pedindo dinheiro por um gasto que já não existe.
    const fatura = await app.prisma.invoice.findFirstOrThrow();
    expect(fatura.total.toString()).toBe('11');

    const obrigacao = await app.prisma.obligation.findFirstOrThrow({
      where: { originType: 'INVOICE', originId: fatura.id },
    });
    expect(obrigacao.amount.toString()).toBe('11');
  });

  it('cancela a cobrança do terceiro que a linha havia gerado', async () => {
    const bruno = await pessoa('Bruno');
    const id = await importar();

    await app.inject({
      method: 'PUT',
      url: `/lancamentos/${id}/rateio`,
      headers: { cookie },
      payload: { modo: 'VALORES', cotas: [{ pessoaId: bruno, valor: '40.00' }] },
    });

    await excluir(id);

    // A cobrança some da vida do Bruno: ele não deve mais nada por uma compra que deixou
    // de existir.
    expect(await app.prisma.entryShare.count()).toBe(0);

    const repasse = await app.prisma.obligation.findFirstOrThrow({
      where: { originType: 'CARD_ENTRY' },
    });
    expect(repasse.status).toBe('CANCELLED');
  });

  it('recusa quando a cota já foi paga', async () => {
    const bruno = await pessoa('Bruno');
    const id = await importar();

    await app.inject({
      method: 'PUT',
      url: `/lancamentos/${id}/rateio`,
      headers: { cookie },
      payload: { modo: 'VALORES', cotas: [{ pessoaId: bruno, valor: '40.00' }] },
    });

    const repasse = await app.prisma.obligation.findFirstOrThrow({
      where: { originType: 'CARD_ENTRY' },
    });

    await app.inject({
      method: 'POST',
      url: `/lancamentos/${repasse.id}/baixa`,
      headers: { cookie },
      payload: { dataDaBaixa: '2026-08-20', valorPago: '40.00' },
    });

    const resposta = await excluir(id);

    // O dinheiro trocou de mãos: apagar a linha sumiria com o registro do que o Bruno pagou.
    expect(resposta.statusCode).toBe(422);
    expect(await app.prisma.invoiceEntry.count()).toBe(2);
  });

  it('não exclui lançamento de outro usuário', async () => {
    const id = await importar();

    await criarUsuario(app, { email: 'zeca@exemplo.com' });
    const dele = await logar(app, 'zeca@exemplo.com');

    const resposta = await excluir(id, dele);

    expect(resposta.statusCode).toBe(404);
    expect(await app.prisma.invoiceEntry.count()).toBe(2);
  });
});

function somarValores(cotas: { amount: { toString(): string } }[]): string {
  const total = cotas.reduce(
    (soma, cota) => soma + Math.round(Number(cota.amount.toString()) * 100),
    0,
  );

  return (total / 100).toFixed(2);
}

function somaDasObrigacoes(obrigacoes: { amount: { toString(): string } }[]): string {
  return somarValores(obrigacoes);
}

describe('assinatura recorrente cobrada no cartão', () => {
  const NETFLIX = {
    direcao: 'PAYABLE',
    descricao: 'Netflix',
    valor: '55.90',
    diaDoVencimento: 15,
    formaDePagamento: 'CREDIT_CARD',
    inicioEm: '2026-08',
  };

  function criarAssinatura(payload: Record<string, unknown>) {
    return app.inject({ method: 'POST', url: '/recorrencias', headers: { cookie }, payload });
  }

  function abrirOrcamento(mes: string) {
    return app.inject({ method: 'GET', url: `/orcamento?mes=${mes}`, headers: { cookie } });
  }

  it('nasce como linha projetada da fatura, não como título avulso', async () => {
    await criarAssinatura({ ...NETFLIX, cartaoId });

    await abrirOrcamento('2026-08');

    const linha = await app.prisma.invoiceEntry.findFirstOrThrow({
      where: { description: 'Netflix' },
      include: { invoice: true },
    });

    expect(linha.projected).toBe(true);
    expect(linha.recurrenceId).not.toBeNull();
    expect(linha.invoice.referenceMonth.trim()).toBe('2026-08');
    // A obrigação da fatura existe; a da recorrência não, senão a assinatura seria cobrada
    // duas vezes no mesmo mês.
    expect(await app.prisma.obligation.count({ where: { originType: 'RECURRENCE' } })).toBe(0);
  });

  it('entra no previsto do mês antes de o extrato chegar', async () => {
    await criarAssinatura({ ...NETFLIX, cartaoId });

    // O mês de referência da fatura é o do vencimento, então a fatura de agosto vence em
    // agosto: a assinatura projetada nela pesa no orçamento de agosto mesmo.
    const orcamento = await abrirOrcamento('2026-08');

    // A projeção soma no total da fatura, e o total da fatura é o previsto. O realizado
    // segue zerado: nada foi pago ainda, e é essa diferença que a home mostra.
    expect(orcamento.json().saidas.previsto).toBe('55.90');
    expect(orcamento.json().saidas.realizado).toBe('0.00');
  });

  it('não duplica ao abrir o mesmo mês de novo', async () => {
    await criarAssinatura({ ...NETFLIX, cartaoId });

    await abrirOrcamento('2026-08');
    await abrirOrcamento('2026-08');

    expect(await app.prisma.invoiceEntry.count({ where: { description: 'Netflix' } })).toBe(1);
  });

  it('projeta em cada mês da vigência', async () => {
    await criarAssinatura({ ...NETFLIX, cartaoId });

    await abrirOrcamento('2026-08');
    await abrirOrcamento('2026-09');

    const linhas = await app.prisma.invoiceEntry.findMany({
      where: { description: 'Netflix' },
      include: { invoice: true },
      orderBy: { date: 'asc' },
    });

    expect(linhas.map((linha) => linha.invoice.referenceMonth.trim())).toEqual([
      '2026-08',
      '2026-09',
    ]);
  });

  it('o extrato confirma a projeção em vez de duplicá-la', async () => {
    await criarAssinatura({ ...NETFLIX, cartaoId, diaDoVencimento: 20 });
    await abrirOrcamento('2026-08');

    const previa = (await analisar('netflix-agosto.csv')).json();
    await confirmar(previa, { mesSelecionado: '2026-08' });

    const linhas = await app.prisma.invoiceEntry.findMany({
      where: { recurrenceId: { not: null } },
    });

    // Uma linha só, agora confirmada e com o valor do extrato. Duas somariam a Netflix duas
    // vezes no total da fatura, e a pessoa veria o dobro do que o cartão vai cobrar.
    expect(linhas).toHaveLength(1);
    expect(linhas[0]!.projected).toBe(false);
    expect(linhas[0]!.amount.toString()).toBe('59.9');
  });

  it('casa a projeção mesmo com valor e data diferentes do combinado', async () => {
    // Reajuste de preço de streaming é o caso comum: o hash não casa as duas, e é por isso
    // que a reconciliação usa a descrição da assinatura.
    await criarAssinatura({ ...NETFLIX, cartaoId, valor: '39.90', diaDoVencimento: 2 });
    await abrirOrcamento('2026-08');

    const previa = (await analisar('netflix-agosto.csv')).json();
    await confirmar(previa, { mesSelecionado: '2026-08' });

    const fatura = await app.prisma.invoice.findFirstOrThrow({
      where: { referenceMonth: '2026-08' },
    });

    expect(fatura.total.toString()).toBe('59.9');
  });

  it('preserva a categoria já ajustada na projeção ao confirmar', async () => {
    const categoria = await app.inject({
      method: 'POST',
      url: '/categorias',
      headers: { cookie },
      payload: { nome: 'Streaming' },
    });

    await criarAssinatura({ ...NETFLIX, cartaoId, categoriaId: categoria.json().id });
    await abrirOrcamento('2026-08');

    const previa = (await analisar('netflix-agosto.csv')).json();
    await confirmar(previa, { mesSelecionado: '2026-08' });

    const linha = await app.prisma.invoiceEntry.findFirstOrThrow({
      where: { recurrenceId: { not: null } },
    });

    // Confirmar atualiza a linha em vez de apagar e criar: apagar perderia a categoria e o
    // rateio que a pessoa já tinha lançado ali.
    expect(linha.categoryId).toBe(categoria.json().id);
  });

  it('encerrar a assinatura apaga as projeções futuras e mantém as confirmadas', async () => {
    const assinatura = await criarAssinatura({ ...NETFLIX, cartaoId });
    await abrirOrcamento('2026-08');
    await abrirOrcamento('2099-12');

    await app.inject({
      method: 'DELETE',
      url: `/recorrencias/${assinatura.json().id}`,
      headers: { cookie },
    });

    const restantes = await app.prisma.invoiceEntry.findMany({
      where: { description: 'Netflix' },
      include: { invoice: true },
    });

    // A projeção de 2099 era previsão de uma cobrança que não vai mais acontecer. A de
    // agosto de 2026 já passou, e apagá-la mudaria o total de uma fatura já conferida.
    expect(restantes.map((linha) => linha.invoice.referenceMonth.trim())).toEqual(['2026-08']);
  });

  it('recusa cartão de outro usuário', async () => {
    await criarUsuario(app, { email: 'bruno@exemplo.com' });
    const cookieDoBruno = await logar(app, 'bruno@exemplo.com');

    const alheio = await app.inject({
      method: 'POST',
      url: '/cartoes',
      headers: { cookie: cookieDoBruno },
      payload: { nome: 'Outro', diaDeFechamento: 10, diaDeVencimento: 20 },
    });

    const resposta = await criarAssinatura({ ...NETFLIX, cartaoId: alheio.json().id });

    expect(resposta.statusCode).toBe(404);
  });

  it('sem cartão segue sendo título avulso', async () => {
    await criarAssinatura({ ...NETFLIX, formaDePagamento: 'CASH' });

    await abrirOrcamento('2026-08');

    expect(await app.prisma.obligation.count({ where: { originType: 'RECURRENCE' } })).toBe(1);
    expect(await app.prisma.invoiceEntry.count()).toBe(0);
  });
});

describe('o banco corrige a data de uma compra entre dois extratos', () => {
  /**
   * O caso é real e foi observado em produção: o Nubank exporta a compra como pendente numa
   * data e, quando ela liquida, reexporta com outra. `Atacado Exemplo R$ 56,99` saiu como 21/08
   * num extrato e como 22/08 no seguinte, e a fatura ficou com o valor duas vezes.
   */
  async function importar(arquivo: string) {
    const previa = (await analisar(arquivo)).json();

    return (await confirmar(previa, { mesSelecionado: '2026-08' })).json();
  }

  it('reconhece a mesma compra com a data corrigida, em vez de lançar de novo', async () => {
    await importar('nubank-data-ajustada-antes.csv');
    const segundo = await importar('nubank-data-ajustada-depois.csv');

    const doAtacado = await app.prisma.invoiceEntry.findMany({
      where: { description: 'Atacado Exemplo' },
    });

    expect(doAtacado).toHaveLength(1);
    expect(doAtacado[0]!.date.toISOString()).toContain('2026-08-22');
    expect(segundo.datasCorrigidas).toBe(1);
  });

  it('o total da fatura continua batendo com o do extrato', async () => {
    await importar('nubank-data-ajustada-antes.csv');
    await importar('nubank-data-ajustada-depois.csv');

    const fatura = await app.prisma.invoice.findFirstOrThrow({
      where: { referenceMonth: '2026-08' },
    });

    // 56,99 + 9,79 + 11,00 × 3 = 99,78. Com a duplicata seriam 156,77.
    expect(fatura.total.toString()).toBe('99.78');
  });

  it('não encosta em compras iguais e legítimas de dias diferentes', async () => {
    await importar('nubank-data-ajustada-antes.csv');
    await importar('nubank-data-ajustada-depois.csv');

    // Três `Bar Exemplo R$ 11,00`, em 16, 17 e 20 de agosto. O extrato traz três e a fatura
    // tem três: a conta fecha, e nada ali é tratado como correção de data.
    const doBar = await app.prisma.invoiceEntry.findMany({
      where: { description: 'Bar Exemplo' },
      orderBy: { date: 'asc' },
    });

    expect(doBar).toHaveLength(3);
    expect(doBar.map((linha) => linha.date.toISOString().slice(0, 10))).toEqual([
      '2026-08-16',
      '2026-08-17',
      '2026-08-20',
    ]);
  });

  it('reimportar o mesmo arquivo segue sem corrigir data nenhuma', async () => {
    await importar('nubank-data-ajustada-antes.csv');
    const denovo = await importar('nubank-data-ajustada-antes.csv');

    // A idempotência não pode depender da reconciliação: aqui todo hash casa exato, e o
    // caminho novo nem chega a ser exercido.
    expect(denovo.datasCorrigidas).toBe(0);
    expect(denovo.lancamentosIgnorados).toBe(5);
    expect(await app.prisma.invoiceEntry.count()).toBe(5);
  });

  it('preserva a categoria e o rateio já ajustados na linha', async () => {
    const categoria = await app.inject({
      method: 'POST',
      url: '/categorias',
      headers: { cookie },
      payload: { nome: 'Mercado' },
    });

    await importar('nubank-data-ajustada-antes.csv');

    const antes = await app.prisma.invoiceEntry.findFirstOrThrow({
      where: { description: 'Atacado Exemplo' },
    });

    await app.inject({
      method: 'PATCH',
      url: `/lancamentos/${antes.id}/categoria`,
      headers: { cookie },
      payload: { categoriaId: categoria.json().id },
    });

    await importar('nubank-data-ajustada-depois.csv');

    const depois = await app.prisma.invoiceEntry.findFirstOrThrow({
      where: { description: 'Atacado Exemplo' },
    });

    // Atualizar em vez de apagar e criar é o que preserva o trabalho de classificação: a
    // linha é a mesma, só a data mudou.
    expect(depois.id).toBe(antes.id);
    expect(depois.categoryId).toBe(categoria.json().id);
  });
});

describe('o total da fatura, partido em realizado e previsto', () => {
  it('conta a parcela futura como firme e só a projeção solta como previsto', async () => {
    const previa = (await analisar('nubank-agosto.csv')).json();
    await confirmar(previa, { mesSelecionado: '2026-08' });

    const setembro = await app.prisma.invoice.findFirstOrThrow({
      where: { referenceMonth: '2026-09' },
      include: { entries: true },
    });

    // Só a parcela 4/10 caiu em setembro, e ela é projetada — ainda não veio em extrato.
    expect(setembro.entries).toHaveLength(1);
    expect(setembro.entries[0]!.projected).toBe(true);

    // Uma assinatura projetada na mesma fatura: projetada como a parcela, mas sem
    // parcelamento por trás. É esta que pode deixar de existir.
    await app.prisma.invoiceEntry.create({
      data: {
        invoiceId: setembro.id,
        date: setembro.dueDate,
        description: 'Barbearia',
        amount: '50.00',
        projected: true,
        dedupeHash: 'assinatura-projetada-de-teste',
      },
    });

    const faturas = await app.inject({
      method: 'GET',
      url: `/cartoes/${cartaoId}/faturas`,
      headers: { cookie },
    });

    const fatura = faturas
      .json()
      .find((item: { mesDeReferencia: string }) => item.mesDeReferencia.trim() === '2026-09');

    // A parcela contratada entra no realizado mesmo sem extrato; a assinatura, não.
    expect(paraNumero(fatura.totalRealizado)).toBe(
      paraNumero(setembro.entries[0]!.amount.toString()),
    );
    expect(paraNumero(fatura.totalPrevisto)).toBe(50);

    const lancamentos = await app.inject({
      method: 'GET',
      url: `/faturas/${fatura.id}/lancamentos`,
      headers: { cookie },
    });

    expect(
      lancamentos
        .json()
        .map((item: { descricao: string; projetado: boolean; estimado: boolean }) => [
          item.descricao,
          item.projetado,
          item.estimado,
        ]),
    ).toEqual(
      expect.arrayContaining([
        [setembro.entries[0]!.description, true, false],
        ['Barbearia', true, true],
      ]),
    );
  });

  it('os dois somados dão o total da fatura', async () => {
    const previa = (await analisar('brasileiro-com-pagamento.csv')).json();
    await confirmar(previa, { mesSelecionado: '2026-08' });

    const faturas = (
      await app.inject({
        method: 'GET',
        url: `/cartoes/${cartaoId}/faturas`,
        headers: { cookie },
      })
    ).json();

    for (const fatura of faturas) {
      expect(paraNumero(fatura.totalRealizado) + paraNumero(fatura.totalPrevisto)).toBeCloseTo(
        paraNumero(fatura.total),
        2,
      );
    }
  });

  it('o detalhe da fatura traz os mesmos dois números', async () => {
    const previa = (await analisar('brasileiro-com-pagamento.csv')).json();
    const resultado = (await confirmar(previa, { mesSelecionado: '2026-08' })).json();
    const faturaId = resultado.faturasAfetadas[0].faturaId;

    const detalhe = await app.inject({
      method: 'GET',
      url: `/faturas/${faturaId}`,
      headers: { cookie },
    });

    // O resumo do topo da tela lê daqui; divergir da lista faria o mesmo mês mostrar dois
    // números diferentes conforme a tela.
    expect(detalhe.json()).toHaveProperty('totalRealizado');
    expect(detalhe.json()).toHaveProperty('totalPrevisto');
    expect(
      paraNumero(detalhe.json().totalRealizado) + paraNumero(detalhe.json().totalPrevisto),
    ).toBeCloseTo(paraNumero(detalhe.json().total), 2);
  });

  it('o resultado da importação mostra o mesmo total firme da lista, com o previsto à parte', async () => {
    const previa = (await analisar('brasileiro-com-pagamento.csv')).json();
    const resultado = (await confirmar(previa, { mesSelecionado: '2026-08' })).json();

    for (const afetada of resultado.faturasAfetadas) {
      const detalhe = (
        await app.inject({
          method: 'GET',
          url: `/faturas/${afetada.faturaId}`,
          headers: { cookie },
        })
      ).json();

      // Antes o modal trazia `Invoice.total`, que inclui a assinatura projetada, e a mesma
      // fatura aparecia com R$ 40,00 a mais do que na tela que ele acabou de atualizar.
      expect(afetada.total).toBe(detalhe.totalRealizado);
      expect(afetada.previsto).toBe(detalhe.totalPrevisto);
    }
  });

  it('a linha da fatura diz se é projeção', async () => {
    const previa = (await analisar('brasileiro-com-pagamento.csv')).json();
    const resultado = (await confirmar(previa, { mesSelecionado: '2026-08' })).json();

    const deSetembro = resultado.faturasAfetadas.find((f: { mes: string }) => f.mes === '2026-09');

    const lancamentos = await app.inject({
      method: 'GET',
      url: `/faturas/${deSetembro.faturaId}/lancamentos`,
      headers: { cookie },
    });

    // Sem este campo a tela não tem como separar as seções, e a parcela do mês que vem
    // aparece junto das compras que já foram cobradas.
    expect(lancamentos.json()[0].projetado).toBe(true);
  });
});

/** Converte o valor em texto da API para número, só para as comparações dos testes acima. */
function paraNumero(valor: string): number {
  return Number(valor);
}

describe('o banco corrige os centavos de uma compra', () => {
  /**
   * Também observado em produção: `Farmacia Exemplo - Parcela 1/6` saiu por R$ 66,13 num
   * extrato e voltou por R$ 66,15 no seguinte, junto com a data mudada de 24 para 25.
   */
  async function importar(arquivo: string) {
    const previa = (await analisar(arquivo)).json();

    return (await confirmar(previa, { mesSelecionado: '2026-08' })).json();
  }

  it('reconhece a mesma compra e corrige o valor, em vez de lançar de novo', async () => {
    await importar('centavos-corrigidos-antes.csv');
    const segundo = await importar('centavos-corrigidos-depois.csv');

    const daFarmacia = await app.prisma.invoiceEntry.findMany({
      where: { description: 'Farmacia Exemplo' },
    });

    expect(daFarmacia).toHaveLength(1);
    expect(daFarmacia[0]!.amount.toString()).toBe('66.15');
    expect(segundo.datasCorrigidas).toBe(1);
  });

  it('o total da fatura passa a bater com o extrato novo', async () => {
    await importar('centavos-corrigidos-antes.csv');
    await importar('centavos-corrigidos-depois.csv');

    const fatura = await app.prisma.invoice.findFirstOrThrow({
      where: { referenceMonth: '2026-08' },
    });

    // 66,15 + 11,00. Com a duplicata seriam 154,28.
    expect(fatura.total.toString()).toBe('77.15');
  });

  it('não junta compras cujo valor está longe demais', async () => {
    await importar('centavos-corrigidos-antes.csv');

    // R$ 11,00 e R$ 66,15 têm a mesma descrição em nenhum caso, mas o teste guarda a regra:
    // a tolerância é de centavos, não de reais.
    const linhas = await app.prisma.invoiceEntry.findMany({ orderBy: { amount: 'asc' } });
    expect(linhas.map((l) => l.amount.toString())).toEqual(['11', '66.13']);
  });
});

describe('conferência do arquivo com a fatura, antes de gravar', () => {
  it('diz o total do arquivo e como a fatura vai ficar', async () => {
    const previa = (await analisar('nubank-agosto.csv')).json();

    // Fatura vazia: os dois números são o mesmo, e a importação está fiel ao extrato.
    expect(previa.totalDoExtrato).toBe(previa.totalDaFatura);
    expect(previa.naFaturaForaDoExtrato).toEqual([]);
  });

  it('aponta o que está na fatura e não veio neste arquivo', async () => {
    const primeira = (await analisar('nubank-agosto.csv')).json();
    await confirmar(primeira, { mesSelecionado: '2026-08' });

    // Um arquivo com menos linhas que a fatura: é o caso da compra que o banco cancelou e
    // removeu do extrato, e o da duplicata que uma importação antiga deixou para trás.
    const segunda = (await analisar('bar-exemplo.csv')).json();

    expect(segunda.naFaturaForaDoExtrato.length).toBeGreaterThan(0);
    expect(paraNumero(segunda.totalDaFatura)).toBeGreaterThan(paraNumero(segunda.totalDoExtrato));
  });

  it('não acusa divergência ao reimportar o mesmo arquivo', async () => {
    const primeira = (await analisar('nubank-agosto.csv')).json();
    await confirmar(primeira, { mesSelecionado: '2026-08' });

    const segunda = (await analisar('nubank-agosto.csv')).json();

    // Tudo já está na fatura e tudo está no arquivo: os dois lados batem, e nada sobra.
    expect(segunda.totalDaFatura).toBe(segunda.totalDoExtrato);
    expect(segunda.naFaturaForaDoExtrato).toEqual([]);
  });

  /**
   * A prévia precisa fazer a mesma conta que a confirmação faz.
   *
   * Antes ela contava a compra reconciliada duas vezes — o valor inteiro entrando como
   * novidade e a linha antiga sobrando na fatura — e acusava em vermelho uma divergência
   * que a própria confirmação resolvia. Alarme que acende sozinho é alarme que ninguém lê.
   */
  it('não acusa divergência quando o banco só mudou a data da compra', async () => {
    const primeira = (await analisar('nubank-data-ajustada-antes.csv')).json();
    await confirmar(primeira, { mesSelecionado: '2026-08' });

    const segunda = (await analisar('nubank-data-ajustada-depois.csv')).json();

    expect(segunda.datasCorrigidas).toBe(1);
    expect(segunda.naFaturaForaDoExtrato).toEqual([]);
    expect(segunda.totalDaFatura).toBe(segunda.totalDoExtrato);
  });

  it('conta só o centavo corrigido, e não a compra inteira', async () => {
    const primeira = (await analisar('centavos-corrigidos-antes.csv')).json();
    await confirmar(primeira, { mesSelecionado: '2026-08' });

    const segunda = (await analisar('centavos-corrigidos-depois.csv')).json();

    // A fatura tinha 77,13 e o arquivo traz 77,15: entra a diferença de dois centavos, não
    // outros 66,15.
    expect(segunda.datasCorrigidas).toBe(1);
    expect(segunda.totalDoExtrato).toBe('77.15');
    expect(segunda.totalDaFatura).toBe('77.15');
    expect(segunda.naFaturaForaDoExtrato).toEqual([]);
  });

  /**
   * A parcela de um parcelamento antigo não passa pela reconciliação — ela já está
   * projetada e nenhuma linha nova ia entrar. Mas o `dedupeHash` inclui a data, e mudar de
   * 21/08 para 22/08 fazia a parcela certa aparecer como sobra. Seguir o conselho da tela
   * ali apagaria uma parcela real e furaria o parcelamento inteiro.
   */
  it('não manda apagar a parcela cuja data o banco corrigiu', async () => {
    const primeira = (await analisar('parcela-data-ajustada-antes.csv')).json();
    await confirmar(primeira, { mesSelecionado: '2026-08' });

    const segunda = (await analisar('parcela-data-ajustada-depois.csv')).json();

    expect(segunda.parcelamentosAnteriores).toHaveLength(1);
    expect(segunda.naFaturaForaDoExtrato).toEqual([]);
  });

  it('continua apontando a compra que o banco removeu do extrato', async () => {
    const primeira = (await analisar('nubank-data-ajustada-antes.csv')).json();
    await confirmar(primeira, { mesSelecionado: '2026-08' });

    // O mesmo arquivo do teste da data corrigida, menos a compra que o banco cancelou. O
    // pareamento por proximidade não pode engolir a que sumiu de verdade.
    const segunda = (await analisar('bar-exemplo.csv')).json();

    expect(
      segunda.naFaturaForaDoExtrato.map((linha: { descricao: string }) => linha.descricao),
    ).toContain('Atacado Exemplo');
  });
});

/**
 * A parcela projetada é uma promessa: quando o parcelamento entrou, o sistema escreveu nas
 * faturas seguintes o que **espera** ser cobrado. O extrato do mês dela é a cobrança de
 * verdade, e é ele que manda.
 *
 * Isto não acontecia. "Parcelamento anterior" era só informação de tela — chegava o extrato
 * e nada mudava. A parcela ficava previsto para sempre, o realizado da fatura nunca a
 * incluía, e a conferência com o extrato acusava a mesma diferença todo mês.
 */
describe('a parcela projetada, quando o extrato do mês dela chega', () => {
  it('vira realizada, com a data e o valor que o banco cobrou', async () => {
    const agosto = (await analisar('parcelamento-agosto.csv')).json();
    await confirmar(agosto, { mesSelecionado: '2026-08' });

    const setembro = (
      await analisar('parcelamento-setembro.csv', cookie, cartaoId, '2026-09')
    ).json();

    expect(setembro.parcelamentosAnteriores).toHaveLength(1);
    expect(setembro.parcelamentosAnteriores[0].projetada).toBe(true);

    const resultado = await confirmar(setembro, { mesSelecionado: '2026-09' });

    expect(resultado.json().parcelasConfirmadas).toBe(1);

    const parcela = await app.prisma.invoiceEntry.findFirst({
      where: {
        invoice: { cardId: cartaoId, referenceMonth: '2026-09' },
        installmentNumber: 2,
      },
      select: { projected: true, amount: true, description: true },
    });

    expect(parcela?.projected).toBe(false);
    // O banco cobrou 100,50; a projeção tinha escrito 100,00.
    expect(parcela?.amount.toString()).toBe('100.5');
    // A projeção é clonada da primeira parcela e carrega o número dela: sem corrigir a
    // descrição, a fatura de setembro exibia "Parcela 1/3".
    expect(parcela?.description).toBe('Loja X - Parcela 2/3');
  });

  it('deixa a conferência bater, em vez de acusar a diferença todo mês', async () => {
    const agosto = (await analisar('parcelamento-agosto.csv')).json();
    await confirmar(agosto, { mesSelecionado: '2026-08' });

    const setembro = (
      await analisar('parcelamento-setembro.csv', cookie, cartaoId, '2026-09')
    ).json();

    // O arquivo traz a parcela; a fatura tem a projeção dela. Contar só um dos lados fazia a
    // divergência acender sempre — e alarme que acende sempre não é lido.
    expect(setembro.totalDoExtrato).toBe('112.50');
    expect(setembro.totalDaFatura).toBe('112.50');
    expect(setembro.naFaturaForaDoExtrato).toEqual([]);
  });

  /**
   * Duas compras diferentes com a mesma descrição e o mesmo total de parcelas são, para o
   * sistema, o mesmo parcelamento — e a fatura fica com duas linhas de "parcela 4". Casar a
   * linha do arquivo por parcelamento e número só, sem olhar o valor, fazia as duas
   * apontarem para a mesma linha: a segunda gravava por cima da primeira e a importação
   * morria no único de `dedupeHash`.
   */
  it('não atropela duas parcelas de mesmo número na mesma fatura', async () => {
    const primeira = (await analisar('parcelas-gemeas.csv')).json();
    await confirmar(primeira, { mesSelecionado: '2026-08' });

    const segunda = (await analisar('parcelas-gemeas.csv')).json();
    const resposta = await confirmar(segunda, { mesSelecionado: '2026-08' });

    expect(resposta.statusCode).toBe(201);

    const parcelas = await app.prisma.invoiceEntry.findMany({
      where: { invoice: { cardId: cartaoId, referenceMonth: '2026-08' }, installmentNumber: 4 },
      select: { amount: true },
    });

    expect(parcelas.map((item) => item.amount.toString()).sort()).toEqual(['53.85', '86.15']);
  });
});

/**
 * A divergência da conferência vira decisão, e não recado.
 *
 * Antes a tela dizia "confira e apague pela tela da fatura, se for o caso" — o que obrigava
 * a decorar o nome da compra, sair da importação, achar a linha e apagar. Na prática ninguém
 * fazia, e a fatura seguia divergindo do extrato.
 *
 * As duas saídas existem porque o arquivo não distingue os dois casos: a compra que o banco
 * cancelou precisa sair, e a que ele só ainda não processou precisa ficar.
 */
describe('resolver a divergência durante a importação', () => {
  it('apaga o lançamento que a pessoa marcou e faz a fatura bater', async () => {
    const primeira = (await analisar('nubank-data-ajustada-antes.csv')).json();
    await confirmar(primeira, { mesSelecionado: '2026-08' });

    // O mesmo extrato sem a compra que o banco cancelou.
    const segunda = (await analisar('bar-exemplo.csv')).json();
    const sobra = segunda.naFaturaForaDoExtrato.find(
      (linha: { descricao: string }) => linha.descricao === 'Atacado Exemplo',
    );

    expect(sobra).toBeDefined();

    const resultado = await confirmar(segunda, {
      mesSelecionado: '2026-08',
      aRemover: [sobra.id],
    });

    expect(resultado.json().lancamentosRemovidos).toBe(1);

    const restou = await app.prisma.invoiceEntry.findUnique({ where: { id: sobra.id } });

    expect(restou).toBeNull();
  });

  it('mantém o que não foi marcado — apagar nunca é o padrão', async () => {
    const primeira = (await analisar('nubank-data-ajustada-antes.csv')).json();
    await confirmar(primeira, { mesSelecionado: '2026-08' });

    const segunda = (await analisar('bar-exemplo.csv')).json();
    const antes = segunda.naFaturaForaDoExtrato.length;

    expect(antes).toBeGreaterThan(0);

    const resultado = await confirmar(segunda, { mesSelecionado: '2026-08' });

    expect(resultado.json().lancamentosRemovidos).toBe(0);

    const terceira = (await analisar('bar-exemplo.csv')).json();

    expect(terceira.naFaturaForaDoExtrato).toHaveLength(antes);
  });

  /**
   * A lista vem da prévia, e entre a prévia e a confirmação a pessoa pode ter trocado de
   * arquivo. Aceitar o id sem conferir apagaria uma compra que está no extrato — e o erro
   * seria invisível, porque a linha simplesmente deixaria de existir.
   */
  it('recusa apagar uma linha que está neste arquivo', async () => {
    const primeira = (await analisar('nubank-agosto.csv')).json();
    await confirmar(primeira, { mesSelecionado: '2026-08' });

    const gravado = await app.prisma.invoiceEntry.findFirst({
      where: { invoice: { cardId: cartaoId }, description: 'Mercado Sao Joao' },
      select: { id: true },
    });

    const segunda = (await analisar('nubank-agosto.csv')).json();
    const resposta = await confirmar(segunda, {
      mesSelecionado: '2026-08',
      aRemover: [gravado!.id],
    });

    expect(resposta.statusCode).toBe(422);
    expect(resposta.json().mensagem).toContain('está neste arquivo');

    // E nada foi apagado: a recusa aborta a transação inteira.
    expect(await app.prisma.invoiceEntry.findUnique({ where: { id: gravado!.id } })).not.toBeNull();
  });

  it('recusa apagar lançamento de outra pessoa', async () => {
    const primeira = (await analisar('nubank-agosto.csv')).json();
    await confirmar(primeira, { mesSelecionado: '2026-08' });

    const gravado = await app.prisma.invoiceEntry.findFirst({
      where: { invoice: { cardId: cartaoId } },
      select: { id: true },
    });

    await criarUsuario(app, { email: 'bia@exemplo.com', nome: 'Bia' });
    const cookieDaBia = await logar(app, 'bia@exemplo.com');

    const cartaoDaBia = (
      await app.inject({
        method: 'POST',
        url: '/cartoes',
        headers: { cookie: cookieDaBia },
        payload: { nome: 'Outro', diaDeFechamento: 25, diaDeVencimento: 5, compartilhado: true },
      })
    ).json();

    const previaDaBia = (await analisar('bar-exemplo.csv', cookieDaBia, cartaoDaBia.id)).json();

    const resposta = await app.inject({
      method: 'POST',
      url: `/cartoes/${cartaoDaBia.id}/importacoes`,
      headers: { cookie: cookieDaBia },
      payload: {
        nomeDoArquivo: 'fatura.csv',
        mesSelecionado: '2026-08',
        lancamentos: previaDaBia.lancamentos.map((linha: LinhaDaPrevia) => ({
          chave: linha.chave,
          data: linha.data,
          descricao: linha.descricao,
          valor: linha.valor,
          fatura: linha.faturaSugerida,
          responsavelPessoaId: null,
          cotas: [],
          categoriaId: null,
          observacao: null,
          parcelaNumero: linha.parcelaNumero,
          parcelaTotal: linha.parcelaTotal,
          ocorrencia: linha.ocorrencia,
        })),
        novosParcelamentos: [],
        parcelamentosAnteriores: [],
        pagamentos: [],
        lancamentosARemover: [gravado!.id],
        divergenciaAceita: true,
        excedenteAceito: true,
      },
    });

    expect(resposta.statusCode).toBe(404);
    expect(await app.prisma.invoiceEntry.findUnique({ where: { id: gravado!.id } })).not.toBeNull();
  });
});

/**
 * O título a pagar de uma fatura e o que o banco vai cobrar precisam ser o mesmo número.
 *
 * A assinatura projetada entra no total enquanto não há extrato — é a melhor informação
 * disponível para o orçamento do mês que vem. Chegado o extrato, ele é a verdade: uma
 * projeção que ele não trouxe deixou de ser dívida.
 *
 * Não era estético. A fatura pedia R$ 3.636,73 enquanto o banco cobrava R$ 3.596,73, e
 * pagar o que o banco cobra deixava o título em `PARTIAL` com a diferença em aberto para
 * sempre — nunca quitava.
 */
describe('o título da fatura e a assinatura que o extrato não trouxe', () => {
  /** Cria uma projeção de assinatura na fatura do mês, como a recorrência faz. */
  async function projetarAssinatura(mes: string, valor: string) {
    const fatura = await app.prisma.invoice.findFirstOrThrow({
      where: { card: { id: cartaoId }, referenceMonth: mes },
      select: { id: true, dueDate: true },
    });

    await app.prisma.invoiceEntry.create({
      data: {
        invoiceId: fatura.id,
        date: fatura.dueDate,
        description: 'Cortar cabelo',
        amount: valor,
        projected: true,
        dedupeHash: `assinatura-${mes}`,
      },
    });

    return fatura.id;
  }

  async function tituloDa(faturaId: string) {
    return app.prisma.obligation.findFirstOrThrow({
      where: { originType: 'INVOICE', originId: faturaId },
      select: { amount: true },
    });
  }

  it('deixa a projeção fora do título quando o extrato já chegou', async () => {
    const primeira = (await analisar('bar-exemplo.csv')).json();
    await confirmar(primeira, { mesSelecionado: '2026-08' });

    const faturaId = await projetarAssinatura('2026-08', '40.00');

    // Reimportar é o que dispara a sincronização; na tela, qualquer alteração da fatura faz
    // o mesmo.
    const segunda = (await analisar('bar-exemplo.csv')).json();
    await confirmar(segunda, { mesSelecionado: '2026-08' });

    const fatura = await app.prisma.invoice.findUniqueOrThrow({ where: { id: faturaId } });

    // A linha continua na fatura, e o total da fatura continua somando as duas naturezas.
    expect(fatura.total.toString()).toBe('226');

    // O título cobra só o que o banco cobra.
    expect((await tituloDa(faturaId)).amount.toString()).toBe('186');
  });

  it('mantém a projeção no título enquanto nenhum extrato desmentiu', async () => {
    const previa = (await analisar('nubank-agosto.csv')).json();
    await confirmar(previa, { mesSelecionado: '2026-08' });

    // Setembro só tem a parcela 4/10 projetada — nenhum extrato foi importado nela.
    const faturaId = await projetarAssinatura('2026-09', '40.00');

    await app.inject({
      method: 'GET',
      url: `/cartoes/${cartaoId}/faturas`,
      headers: { cookie },
    });

    // A sincronização acontece na gravação; forçamos uma para o teste não depender de tela.
    await app.prisma.$transaction((tx) => sincronizarFatura(tx, faturaId));

    const fatura = await app.prisma.invoice.findUniqueOrThrow({ where: { id: faturaId } });

    expect((await tituloDa(faturaId)).amount.toString()).toBe(fatura.total.toString());
  });

  it('a parcela futura continua no título, tenha o extrato chegado ou não', async () => {
    const previa = (await analisar('nubank-agosto.csv')).json();
    await confirmar(previa, { mesSelecionado: '2026-08' });

    const setembro = await app.prisma.invoice.findFirstOrThrow({
      where: { card: { id: cartaoId }, referenceMonth: '2026-09' },
      select: { id: true, total: true, entries: { select: { projected: true } } },
    });

    // A única linha de setembro é a parcela 4/10, projetada e contratada.
    expect(setembro.entries).toEqual([{ projected: true }]);
    expect((await tituloDa(setembro.id)).amount.toString()).toBe(setembro.total.toString());
  });

  it('a lista de contas mostra o previsto ao lado do que o banco cobra', async () => {
    const primeira = (await analisar('bar-exemplo.csv')).json();
    await confirmar(primeira, { mesSelecionado: '2026-08' });

    const faturaId = await projetarAssinatura('2026-08', '40.00');

    const segunda = (await analisar('bar-exemplo.csv')).json();
    await confirmar(segunda, { mesSelecionado: '2026-08' });

    const contas = await app.inject({
      method: 'GET',
      url: '/lancamentos?direcao=PAYABLE&situacao=TODAS',
      headers: { cookie },
    });

    const titulo = contas
      .json()
      .find((item: { origem: string; id: string }) => item.origem === 'INVOICE');

    expect(titulo.valor).toBe('186');
    expect(titulo.valorPrevisto).toBe('40.00');

    expect(faturaId).toBeDefined();
  });
});

/**
 * A fatura na tela precisa dizer o mesmo que o título dela.
 *
 * `sincronizarFatura` marcava a fatura como paga, mas roda quando a **fatura** muda —
 * importação, edição de linha — e nunca quando alguém dá baixa no título. Quem pagava a
 * fatura via a lista de contas a pagar limpar e a tela do cartão seguir dizendo "Em aberto",
 * até uma importação encostar nela por acaso.
 */
describe('a fatura acompanha a baixa do título dela', () => {
  async function tituloDaFatura() {
    const previa = (await analisar('bar-exemplo.csv')).json();
    await confirmar(previa, { mesSelecionado: '2026-08' });

    const contas = await app.inject({
      method: 'GET',
      url: '/lancamentos?direcao=PAYABLE&situacao=TODAS',
      headers: { cookie },
    });

    return contas.json().find((item: { origem: string }) => item.origem === 'INVOICE') as {
      id: string;
    };
  }

  function faturaDeAgosto() {
    return app.prisma.invoice.findFirstOrThrow({
      where: { card: { id: cartaoId }, referenceMonth: '2026-08' },
      select: { status: true },
    });
  }

  it('fica paga assim que o título recebe baixa', async () => {
    const titulo = await tituloDaFatura();

    expect((await faturaDeAgosto()).status).toBe('OPEN');

    const baixa = await app.inject({
      method: 'POST',
      url: `/lancamentos/${titulo.id}/baixa`,
      headers: { cookie },
      payload: { dataDaBaixa: '2026-09-05' },
    });

    expect(baixa.statusCode).toBe(200);
    expect((await faturaDeAgosto()).status).toBe('PAID');
  });

  it('volta a ficar aberta quando a baixa é estornada', async () => {
    const titulo = await tituloDaFatura();

    await app.inject({
      method: 'POST',
      url: `/lancamentos/${titulo.id}/baixa`,
      headers: { cookie },
      payload: { dataDaBaixa: '2026-09-05' },
    });

    expect((await faturaDeAgosto()).status).toBe('PAID');

    await app.inject({
      method: 'DELETE',
      url: `/lancamentos/${titulo.id}/baixa`,
      headers: { cookie },
    });

    // Fatura paga sem pagamento nenhum é pior que fatura aberta já paga: ela some da lista
    // de quem tem contas a pagar.
    expect((await faturaDeAgosto()).status).toBe('OPEN');
  });

  it('não fica paga com baixa parcial', async () => {
    const titulo = await tituloDaFatura();

    await app.inject({
      method: 'POST',
      url: `/lancamentos/${titulo.id}/baixa`,
      headers: { cookie },
      payload: { dataDaBaixa: '2026-09-05', valorPago: '10.00' },
    });

    expect((await faturaDeAgosto()).status).toBe('OPEN');
  });
});

/**
 * A fatura que é só planejamento precisa ter saída.
 *
 * "Vem de outra tela e precisa ser removido lá" é uma resposta correta que não levava a lugar
 * nenhum: a assinatura projetada num mês que veio e passou sem cobrança nenhuma ficava para
 * sempre na lista de contas a pagar, marcada como atrasada, e a tela da fatura era o único
 * caminho — três telas de distância de onde o incômodo aparece.
 */
describe('apagar a fatura que só tem projeções', () => {
  /** Cria a assinatura no cartão e abre o orçamento, que é o que projeta a linha. */
  async function projetarAssinatura(mes: string, valor: string) {
    await app.inject({
      method: 'POST',
      url: '/recorrencias',
      headers: { cookie },
      payload: {
        direcao: 'PAYABLE',
        descricao: 'Cortar cabelo',
        valor,
        diaDoVencimento: 5,
        formaDePagamento: 'CREDIT_CARD',
        inicioEm: mes,
        cartaoId,
      },
    });

    await app.inject({ method: 'GET', url: `/orcamento?mes=${mes}`, headers: { cookie } });

    const fatura = await app.prisma.invoice.findFirstOrThrow({
      where: { cardId: cartaoId, referenceMonth: mes },
      select: { id: true },
    });

    return fatura.id;
  }

  /** O mês de referência da fatura já é o do vencimento: é nele que o título aparece. */
  function tituloDaFatura(mesDeReferencia: string) {
    return app
      .inject({
        method: 'GET',
        url: `/lancamentos?direcao=PAYABLE&mes=${mesDeReferencia}&situacao=TODAS`,
        headers: { cookie },
      })
      .then((resposta) =>
        resposta.json().find((item: { origem: string }) => item.origem === 'INVOICE'),
      );
  }

  it('some da lista, junto com a fatura e a projeção', async () => {
    const faturaId = await projetarAssinatura('2026-08', '40.00');
    const titulo = await tituloDaFatura('2026-08');

    expect(titulo.removivel).toBe(true);

    const resposta = await app.inject({
      method: 'DELETE',
      url: `/lancamentos/${titulo.id}`,
      headers: { cookie },
    });

    expect(resposta.statusCode).toBe(200);
    expect(await app.prisma.invoice.findUnique({ where: { id: faturaId } })).toBeNull();
    expect(await app.prisma.invoiceEntry.count({ where: { invoiceId: faturaId } })).toBe(0);

    // E não renasce: abrir o orçamento de novo projetaria tudo outra vez sem a marca de pular.
    await app.inject({ method: 'GET', url: '/orcamento?mes=2026-08', headers: { cookie } });

    expect(await tituloDaFatura('2026-08')).toBeUndefined();
  });

  it('não some quando há uma linha do extrato', async () => {
    const previa = (await analisar('bar-exemplo.csv')).json();
    await confirmar(previa, { mesSelecionado: '2026-08' });

    const titulo = await tituloDaFatura('2026-08');

    // Apagar por aqui destruiria compra de verdade a partir de uma tela que nem as mostra.
    expect(titulo.removivel).toBe(false);

    const resposta = await app.inject({
      method: 'DELETE',
      url: `/lancamentos/${titulo.id}`,
      headers: { cookie },
    });

    expect(resposta.statusCode).toBe(422);
    expect(resposta.json().mensagem).toContain('extrato');
    expect(await app.prisma.invoiceEntry.count()).toBeGreaterThan(0);
  });

  it('a assinatura volta a ser projetada no mês seguinte', async () => {
    await projetarAssinatura('2026-08', '40.00');
    const titulo = await tituloDaFatura('2026-08');

    await app.inject({
      method: 'DELETE',
      url: `/lancamentos/${titulo.id}`,
      headers: { cookie },
    });

    await app.inject({ method: 'GET', url: '/orcamento?mes=2026-09', headers: { cookie } });

    // Apagar agosto é dizer "este mês não teve", e não encerrar a assinatura.
    expect(
      await app.prisma.invoiceEntry.count({
        where: { description: 'Cortar cabelo', invoice: { referenceMonth: '2026-09' } },
      }),
    ).toBe(1);
  });
});

/**
 * O mês descontando o que não é seu.
 *
 * A fatura é dívida sua inteira com o banco — é por ela que se dá baixa — mas parte dela
 * volta como "a receber" de outra pessoa. Contar as duas coisas na mesma leitura infla o mês
 * nas duas pontas ao mesmo tempo, e é isso que o cartão "Só meu" desfaz.
 */
describe('o saldo só meu', () => {
  function dashboard(mes: string) {
    return app
      .inject({ method: 'GET', url: `/dashboard?mes=${mes}`, headers: { cookie } })
      .then((resposta) => resposta.json());
  }

  async function pessoa(nome: string) {
    const criada = await app.inject({
      method: 'POST',
      url: '/pessoas',
      headers: { cookie },
      payload: { nome },
    });

    return criada.json().id as string;
  }

  it('tira da fatura a parte que foi repassada', async () => {
    const bruno = await pessoa('Bruno');
    const previa = (await analisar('bar-exemplo.csv')).json();

    // R$ 175,00 do arquivo viram metade do Bruno; os R$ 11,00 continuam inteiros seus.
    await confirmar(previa, {
      mesSelecionado: '2026-08',
      cotas: { '175.00': [{ pessoaId: bruno, valor: '87.50' }] },
    });

    const dados = await dashboard('2026-08');

    // A fatura inteira é 186,00; a sua parte é 98,50.
    expect(dados.saldoPrevisto.saidas).toBe('186.00');
    expect(dados.saldoSoMeu.saidas).toBe('98.50');
  });

  it('não conta o repasse como dinheiro entrando', async () => {
    const bruno = await pessoa('Bruno');
    const previa = (await analisar('bar-exemplo.csv')).json();

    await confirmar(previa, {
      mesSelecionado: '2026-08',
      cotas: { '175.00': [{ pessoaId: bruno, valor: '87.50' }] },
    });

    // O repasse vence **junto com a fatura** (`dueDate: lancamento.invoice.dueDate`): quem
    // divide um gasto no seu cartão te paga quando você paga o banco. Os dois lados do mesmo
    // dinheiro andam sempre no mesmo mês, que é o que mantém o "só meu" fazendo sentido.
    const dados = await dashboard('2026-08');

    // O repasse aparece no a receber do mês, e não entra no "só meu": não é dinheiro novo,
    // é dinheiro seu voltando.
    expect(dados.saldoPrevisto.entradas).toBe('87.50');
    expect(dados.saldoSoMeu.entradas).toBe('0.00');
  });

  it('deixa a conta lançada à mão inteira dos dois lados', async () => {
    await app.inject({
      method: 'POST',
      url: '/lancamentos',
      headers: { cookie },
      payload: {
        direcao: 'PAYABLE',
        descricao: 'Aluguel',
        valor: '1200.00',
        vencimento: '2026-08-10',
        formaDePagamento: 'CASH',
      },
    });

    const dados = await dashboard('2026-08');

    expect(dados.saldoPrevisto.saidas).toBe('1200.00');
    expect(dados.saldoSoMeu.saidas).toBe('1200.00');
  });

  it('fica igual ao previsto quando não há rateio nenhum', async () => {
    const previa = (await analisar('bar-exemplo.csv')).json();
    await confirmar(previa, { mesSelecionado: '2026-08' });

    const dados = await dashboard('2026-08');

    expect(dados.saldoSoMeu.saidas).toBe(dados.saldoPrevisto.saidas);
    expect(dados.saldoSoMeu.saldo).toBe(dados.saldoPrevisto.saldo);
  });

  it('a lista de contas diz a sua parte sem trocar o valor da fatura', async () => {
    const bruno = await pessoa('Bruno');
    const previa = (await analisar('bar-exemplo.csv')).json();

    await confirmar(previa, {
      mesSelecionado: '2026-08',
      cotas: { '175.00': [{ pessoaId: bruno, valor: '87.50' }] },
    });

    const contas = await app.inject({
      method: 'GET',
      url: '/lancamentos?direcao=PAYABLE&mes=2026-08&situacao=TODAS',
      headers: { cookie },
    });

    const fatura = contas.json().find((item: { origem: string }) => item.origem === 'INVOICE');

    // O valor continua sendo o que o banco cobra: é ele que a baixa registra.
    expect(fatura.valor).toBe('186');
    expect(fatura.valorDeTerceiros).toBe('87.50');
  });
});

/**
 * A divisão da fatura na lista de contas.
 *
 * A soma tem de ser a mesma do fechamento de cada pessoa — é cota, não valor cheio da compra
 * em que ela aparece. Duas telas do mesmo app somando de jeitos diferentes é o pior defeito
 * possível aqui: não há como saber qual delas está certa.
 */
describe('a fatura repartida por participante', () => {
  async function pessoa(nome: string) {
    const criada = await app.inject({
      method: 'POST',
      url: '/pessoas',
      headers: { cookie },
      payload: { nome },
    });

    return criada.json().id as string;
  }

  function faturaNaLista() {
    return app
      .inject({
        method: 'GET',
        url: '/lancamentos?direcao=PAYABLE&mes=2026-08&situacao=TODAS',
        headers: { cookie },
      })
      .then((resposta) =>
        resposta.json().find((item: { origem: string }) => item.origem === 'INVOICE'),
      );
  }

  it('lista cada um, você inclusive, do maior para o menor', async () => {
    const mae = await pessoa('Mãe');
    const previa = (await analisar('bar-exemplo.csv')).json();

    // R$ 175,00 divididos: R$ 120,00 da Mãe. Sobram R$ 55,00 seus, mais os R$ 11,00 inteiros.
    await confirmar(previa, {
      mesSelecionado: '2026-08',
      cotas: { '175.00': [{ pessoaId: mae, valor: '120.00' }] },
    });

    const fatura = await faturaNaLista();

    expect(fatura.valor).toBe('186');
    expect(
      fatura.partesDaFatura.map((parte: { nome: string; valor: string; sua: boolean }) => [
        parte.nome,
        parte.valor,
        parte.sua,
      ]),
    ).toEqual([
      ['Mãe', '120.00', false],
      ['Ana', '66.00', true],
    ]);
  });

  it('a soma das partes é o valor da fatura', async () => {
    const mae = await pessoa('Mãe');
    const bruno = await pessoa('Bruno');
    const previa = (await analisar('bar-exemplo.csv')).json();

    await confirmar(previa, {
      mesSelecionado: '2026-08',
      cotas: {
        '175.00': [
          { pessoaId: mae, valor: '100.00' },
          { pessoaId: bruno, valor: '50.00' },
        ],
      },
    });

    const fatura = await faturaNaLista();

    const soma = fatura.partesDaFatura.reduce(
      (total: number, parte: { valor: string }) => total + Math.round(Number(parte.valor) * 100),
      0,
    );

    expect(soma).toBe(Math.round(Number(fatura.valor) * 100));
  });

  it('não reparte a fatura que ninguém dividiu', async () => {
    const previa = (await analisar('bar-exemplo.csv')).json();
    await confirmar(previa, { mesSelecionado: '2026-08' });

    // Uma lista de um item só para dizer que a fatura é toda sua é ruído.
    expect((await faturaNaLista()).partesDaFatura).toEqual([]);
  });

  it('a parte da pessoa é a mesma que o fechamento dela cobra', async () => {
    const mae = await pessoa('Mãe');
    const previa = (await analisar('bar-exemplo.csv')).json();

    await confirmar(previa, {
      mesSelecionado: '2026-08',
      cotas: { '175.00': [{ pessoaId: mae, valor: '120.00' }] },
    });

    const fatura = await faturaNaLista();

    const daMae = fatura.partesDaFatura.find(
      (parte: { nome: string }) => parte.nome === 'Mãe',
    ).valor;

    const aReceber = await app.inject({
      method: 'GET',
      url: '/lancamentos?direcao=RECEIVABLE&mes=2026-08&situacao=TODAS',
      headers: { cookie },
    });

    const cobranca = aReceber
      .json()
      .filter((item: { origem: string }) => item.origem === 'CARD_ENTRY')
      .reduce(
        (total: number, item: { valor: string }) => total + Math.round(Number(item.valor) * 100),
        0,
      );

    expect(Math.round(Number(daMae) * 100)).toBe(cobranca);
  });
});

/**
 * De que fatura o arquivo é.
 *
 * O extrato não diz. A data da compra não serve — o de novembro traz compras de outubro — e o
 * nome do arquivo é a data do download. A **parcela conhecida** é a única linha que sabe: se
 * o sistema projetou a parcela 6 de um parcelamento para novembro, um extrato que traz a
 * parcela 6 é o de novembro.
 *
 * Sem esse aviso, escolher o mês errado importava o extrato inteiro para a fatura errada, e o
 * único sinal era um total que não fechava.
 */
describe('o mês que as parcelas conhecidas apontam', () => {
  it('avisa quando o mês escolhido discorda delas', async () => {
    const agosto = (await analisar('parcelamento-agosto.csv')).json();
    await confirmar(agosto, { mesSelecionado: '2026-08' });

    // A parcela 2/3 foi projetada para setembro. Lendo o mesmo extrato como se fosse outubro,
    // ela continua dizendo setembro.
    const previa = (
      await analisar('parcelamento-setembro.csv', cookie, cartaoId, '2026-10')
    ).json();

    expect(previa.mesProvavel).toBe('2026-09');
    expect(previa.parcelasNoMesProvavel).toBe(1);
    expect(previa.parcelasConhecidas).toBe(1);
  });

  it('fica calado quando elas concordam com o mês escolhido', async () => {
    const agosto = (await analisar('parcelamento-agosto.csv')).json();
    await confirmar(agosto, { mesSelecionado: '2026-08' });

    const previa = (
      await analisar('parcelamento-setembro.csv', cookie, cartaoId, '2026-09')
    ).json();

    expect(previa.parcelasConhecidas).toBe(1);
    expect(previa.mesProvavel).toBeNull();
  });

  it('fica calado quando não há parcela conhecida para opinar', async () => {
    const previa = (await analisar('bar-exemplo.csv')).json();

    expect(previa.parcelasConhecidas).toBe(0);
    expect(previa.mesProvavel).toBeNull();
  });

  /**
   * Uma parcela sozinha discordando é mais provavelmente um parcelamento com o mês de início
   * errado do que o extrato inteiro no lugar errado. Mandar trocar o mês por causa dela seria
   * pior que ficar calado.
   */
  it('exige maioria antes de opinar', async () => {
    const agosto = (await analisar('parcelamento-agosto.csv')).json();
    await confirmar(agosto, { mesSelecionado: '2026-08' });

    const outro = (await analisar('parcelas-gemeas.csv')).json();
    await confirmar(outro, { mesSelecionado: '2026-08' });

    // Setembro: as duas gêmeas apontam para setembro e a 2/3 também. Maioria absoluta,
    // e ela é o mês escolhido — nada a dizer.
    const certo = (await analisar('parcelamento-setembro.csv', cookie, cartaoId, '2026-09')).json();

    expect(certo.mesProvavel).toBeNull();
  });
});

/**
 * A fatura não pode vencer antes de fechar.
 *
 * O mês de referência é o mês em que ela **vence** — é como o banco a chama e como se fala
 * dela. O fechamento vem antes: com `fecha 30, vence 6`, a fatura de setembro fecha em 30/08
 * e é paga em 06/09.
 *
 * Já saiu errado duas vezes. Primeiro os dois no mês de referência, e a fatura vencia antes de
 * existir. Depois o vencimento empurrado para o mês seguinte, o que arruma o sinal e move a
 * metade errada — quem anda é o fechamento, para trás.
 */
describe('quando a fatura fecha e quando vence', () => {
  async function cartaoCom(fechamento: number, vencimento: number) {
    const criado = await app.inject({
      method: 'POST',
      url: '/cartoes',
      headers: { cookie },
      payload: {
        nome: `Teste ${fechamento}/${vencimento}`,
        diaDeFechamento: fechamento,
        diaDeVencimento: vencimento,
        compartilhado: true,
      },
    });

    return criado.json().id as string;
  }

  /** O helper geral posta no cartão do `beforeEach`; aqui cada teste tem o seu. */
  async function faturaDe(cartao: string, mes: string) {
    const previa = (await analisar('bar-exemplo.csv', cookie, cartao, mes)).json();

    await app.inject({
      method: 'POST',
      url: `/cartoes/${cartao}/importacoes`,
      headers: { cookie },
      payload: {
        nomeDoArquivo: 'fatura.csv',
        mesSelecionado: mes,
        lancamentos: previa.lancamentos.map((linha: LinhaDaPrevia) => ({
          chave: linha.chave,
          data: linha.data,
          descricao: linha.descricao,
          valor: linha.valor,
          fatura: linha.faturaSugerida,
          responsavelPessoaId: null,
          cotas: [],
          categoriaId: null,
          observacao: null,
          parcelaNumero: linha.parcelaNumero,
          parcelaTotal: linha.parcelaTotal,
          ocorrencia: linha.ocorrencia,
        })),
        novosParcelamentos: [],
        parcelamentosAnteriores: [],
        pagamentos: [],
        divergenciaAceita: true,
        excedenteAceito: true,
      },
    });

    return app.prisma.invoice.findFirstOrThrow({
      where: { cardId: cartao, referenceMonth: mes },
      select: { id: true, closingDate: true, dueDate: true },
    });
  }

  it('fecha no mês anterior quando o fechamento vem depois do vencimento', async () => {
    const cartao = await cartaoCom(30, 6);
    const fatura = await faturaDe(cartao, '2026-10');

    // O caso do usuário: a fatura de setembro fechou em 30/08 e venceu em 06/09.
    expect(fatura.closingDate.toISOString().slice(0, 10)).toBe('2026-09-30');
    expect(fatura.dueDate.toISOString().slice(0, 10)).toBe('2026-10-06');
  });

  it('fecha no próprio mês quando o fechamento vem antes do vencimento', async () => {
    const cartao = await cartaoCom(9, 10);
    const fatura = await faturaDe(cartao, '2026-10');

    expect(fatura.closingDate.toISOString().slice(0, 10)).toBe('2026-10-09');
    expect(fatura.dueDate.toISOString().slice(0, 10)).toBe('2026-10-10');
  });

  it('nunca vence antes de fechar', async () => {
    for (const [fechamento, vencimento] of [
      [25, 5],
      [30, 6],
      [9, 10],
      [1, 1],
      [31, 31],
    ]) {
      const cartao = await cartaoCom(fechamento!, vencimento!);
      const fatura = await faturaDe(cartao, '2026-10');

      expect(fatura.dueDate.getTime()).toBeGreaterThan(fatura.closingDate.getTime());
    }
  });

  it('vira o ano junto', async () => {
    const cartao = await cartaoCom(30, 6);
    const fatura = await faturaDe(cartao, '2026-01');

    expect(fatura.closingDate.toISOString().slice(0, 10)).toBe('2025-12-30');
    expect(fatura.dueDate.toISOString().slice(0, 10)).toBe('2026-01-06');
  });

  it('o título da fatura vence junto com ela', async () => {
    const cartao = await cartaoCom(30, 6);
    const fatura = await faturaDe(cartao, '2026-10');

    const titulo = await app.prisma.obligation.findFirstOrThrow({
      where: { originType: 'INVOICE', originId: fatura.id },
      select: { dueDate: true },
    });

    expect(titulo.dueDate.toISOString().slice(0, 10)).toBe(
      fatura.dueDate.toISOString().slice(0, 10),
    );
  });
});

/**
 * A divisão da fatura na lista de contas.
 *
 * A soma tem de ser a mesma do fechamento de cada pessoa — é cota, não valor cheio da compra
 * em que ela aparece. Duas telas do mesmo app somando de jeitos diferentes é o pior defeito
 * possível aqui: não há como saber qual delas está certa.
 */
describe('a fatura repartida por participante', () => {
  async function pessoa(nome: string) {
    const criada = await app.inject({
      method: 'POST',
      url: '/pessoas',
      headers: { cookie },
      payload: { nome },
    });

    return criada.json().id as string;
  }

  function faturaNaLista() {
    return app
      .inject({
        method: 'GET',
        url: '/lancamentos?direcao=PAYABLE&mes=2026-08&situacao=TODAS',
        headers: { cookie },
      })
      .then((resposta) =>
        resposta.json().find((item: { origem: string }) => item.origem === 'INVOICE'),
      );
  }

  it('lista cada um, você inclusive, do maior para o menor', async () => {
    const mae = await pessoa('Mãe');
    const previa = (await analisar('bar-exemplo.csv')).json();

    // R$ 175,00 divididos: R$ 120,00 da Mãe. Sobram R$ 55,00 seus, mais os R$ 11,00 inteiros.
    await confirmar(previa, {
      mesSelecionado: '2026-08',
      cotas: { '175.00': [{ pessoaId: mae, valor: '120.00' }] },
    });

    const fatura = await faturaNaLista();

    expect(fatura.valor).toBe('186');
    expect(
      fatura.partesDaFatura.map((parte: { nome: string; valor: string; sua: boolean }) => [
        parte.nome,
        parte.valor,
        parte.sua,
      ]),
    ).toEqual([
      ['Mãe', '120.00', false],
      ['Ana', '66.00', true],
    ]);
  });

  it('a soma das partes é o valor da fatura', async () => {
    const mae = await pessoa('Mãe');
    const bruno = await pessoa('Bruno');
    const previa = (await analisar('bar-exemplo.csv')).json();

    await confirmar(previa, {
      mesSelecionado: '2026-08',
      cotas: {
        '175.00': [
          { pessoaId: mae, valor: '100.00' },
          { pessoaId: bruno, valor: '50.00' },
        ],
      },
    });

    const fatura = await faturaNaLista();

    const soma = fatura.partesDaFatura.reduce(
      (total: number, parte: { valor: string }) => total + Math.round(Number(parte.valor) * 100),
      0,
    );

    expect(soma).toBe(Math.round(Number(fatura.valor) * 100));
  });

  it('não reparte a fatura que ninguém dividiu', async () => {
    const previa = (await analisar('bar-exemplo.csv')).json();
    await confirmar(previa, { mesSelecionado: '2026-08' });

    // Uma lista de um item só para dizer que a fatura é toda sua é ruído.
    expect((await faturaNaLista()).partesDaFatura).toEqual([]);
  });

  it('a parte da pessoa é a mesma que o fechamento dela cobra', async () => {
    const mae = await pessoa('Mãe');
    const previa = (await analisar('bar-exemplo.csv')).json();

    await confirmar(previa, {
      mesSelecionado: '2026-08',
      cotas: { '175.00': [{ pessoaId: mae, valor: '120.00' }] },
    });

    const fatura = await faturaNaLista();

    const daMae = fatura.partesDaFatura.find(
      (parte: { nome: string }) => parte.nome === 'Mãe',
    ).valor;

    const aReceber = await app.inject({
      method: 'GET',
      url: '/lancamentos?direcao=RECEIVABLE&mes=2026-08&situacao=TODAS',
      headers: { cookie },
    });

    const cobranca = aReceber
      .json()
      .filter((item: { origem: string }) => item.origem === 'CARD_ENTRY')
      .reduce(
        (total: number, item: { valor: string }) => total + Math.round(Number(item.valor) * 100),
        0,
      );

    expect(Math.round(Number(daMae) * 100)).toBe(cobranca);
  });
});

/**
 * De que fatura o arquivo é.
 *
 * O extrato não diz. A data da compra não serve — o de novembro traz compras de outubro — e o
 * nome do arquivo é a data do download. A **parcela conhecida** é a única linha que sabe: se
 * o sistema projetou a parcela 6 de um parcelamento para novembro, um extrato que traz a
 * parcela 6 é o de novembro.
 *
 * Sem esse aviso, escolher o mês errado importava o extrato inteiro para a fatura errada, e o
 * único sinal era um total que não fechava.
 */
describe('o mês que as parcelas conhecidas apontam', () => {
  it('avisa quando o mês escolhido discorda delas', async () => {
    const agosto = (await analisar('parcelamento-agosto.csv')).json();
    await confirmar(agosto, { mesSelecionado: '2026-08' });

    // A parcela 2/3 foi projetada para setembro. Lendo o mesmo extrato como se fosse outubro,
    // ela continua dizendo setembro.
    const previa = (
      await analisar('parcelamento-setembro.csv', cookie, cartaoId, '2026-10')
    ).json();

    expect(previa.mesProvavel).toBe('2026-09');
    expect(previa.parcelasNoMesProvavel).toBe(1);
    expect(previa.parcelasConhecidas).toBe(1);
  });

  it('fica calado quando elas concordam com o mês escolhido', async () => {
    const agosto = (await analisar('parcelamento-agosto.csv')).json();
    await confirmar(agosto, { mesSelecionado: '2026-08' });

    const previa = (
      await analisar('parcelamento-setembro.csv', cookie, cartaoId, '2026-09')
    ).json();

    expect(previa.parcelasConhecidas).toBe(1);
    expect(previa.mesProvavel).toBeNull();
  });

  it('fica calado quando não há parcela conhecida para opinar', async () => {
    const previa = (await analisar('bar-exemplo.csv')).json();

    expect(previa.parcelasConhecidas).toBe(0);
    expect(previa.mesProvavel).toBeNull();
  });

  /**
   * Uma parcela sozinha discordando é mais provavelmente um parcelamento com o mês de início
   * errado do que o extrato inteiro no lugar errado. Mandar trocar o mês por causa dela seria
   * pior que ficar calado.
   */
  it('exige maioria antes de opinar', async () => {
    const agosto = (await analisar('parcelamento-agosto.csv')).json();
    await confirmar(agosto, { mesSelecionado: '2026-08' });

    const outro = (await analisar('parcelas-gemeas.csv')).json();
    await confirmar(outro, { mesSelecionado: '2026-08' });

    // Setembro: as duas gêmeas apontam para setembro e a 2/3 também. Maioria absoluta,
    // e ela é o mês escolhido — nada a dizer.
    const certo = (await analisar('parcelamento-setembro.csv', cookie, cartaoId, '2026-09')).json();

    expect(certo.mesProvavel).toBeNull();
  });
});
/**
 * De onde sai o número de cada card de saldo.
 *
 * O total do detalhamento **tem** de ser o do card. Os dois saem da mesma função
 * (`contribuicaoDe`), e é isso que estes testes amarram: uma segunda conta na tela de detalhe
 * divergiria no primeiro ajuste que alguém fizesse só de um lado, e aí nenhum dos dois
 * números mereceria confiança.
 */
describe('o detalhamento de um card de saldo', () => {
  async function pessoa(nome: string) {
    const criada = await app.inject({
      method: 'POST',
      url: '/pessoas',
      headers: { cookie },
      payload: { nome },
    });

    return criada.json().id as string;
  }

  function detalhe(leitura: string, mes = '2026-08') {
    return app
      .inject({
        method: 'GET',
        url: `/dashboard/saldos/${leitura}?mes=${mes}`,
        headers: { cookie },
      })
      .then((resposta) => resposta.json());
  }

  function dashboard(mes = '2026-08') {
    return app
      .inject({ method: 'GET', url: `/dashboard?mes=${mes}`, headers: { cookie } })
      .then((resposta) => resposta.json());
  }

  /** Fatura de R$ 186,00 com R$ 87,50 repassados à Mãe. */
  async function importarComRateio() {
    const mae = await pessoa('Mãe');
    const previa = (await analisar('bar-exemplo.csv')).json();

    await confirmar(previa, {
      mesSelecionado: '2026-08',
      cotas: { '175.00': [{ pessoaId: mae, valor: '87.50' }] },
    });
  }

  it('bate com o card nas quatro leituras', async () => {
    await importarComRateio();

    const dados = await dashboard();

    const cards = [
      ['REALIZADO', dados.saldoRealizado],
      ['SO_MEU', dados.saldoSoMeu],
      ['PREVISTO', dados.saldoPrevisto],
      ['COM_ESTIMATIVAS', dados.saldoPrevistoComEstimativas],
    ] as const;

    for (const [leitura, card] of cards) {
      const composicao = await detalhe(leitura);

      expect({ leitura, ...composicao }).toMatchObject({
        leitura,
        totalDeEntradas: card.entradas,
        totalDeSaidas: card.saidas,
        saldo: card.saldo,
      });
    }
  });

  it('lista a contribuição da linha, e não o valor cheio dela', async () => {
    await importarComRateio();

    const soMeu = await detalhe('SO_MEU');
    const fatura = soMeu.saidas.find((linha: { origem: string }) => linha.origem === 'INVOICE');

    // A fatura soma 186,00, mas 87,50 são da Mãe: no "só meu" ela pesa 98,50.
    expect(fatura.valor).toBe('98.50');
    // E o cheio vem junto, senão a linha parece erro de conta.
    expect(fatura.valorCheio).toBe('186.00');
  });

  it('não repete o valor cheio quando ele é a própria contribuição', async () => {
    await importarComRateio();

    const previsto = await detalhe('PREVISTO');
    const fatura = previsto.saidas.find((linha: { origem: string }) => linha.origem === 'INVOICE');

    expect(fatura.valor).toBe('186.00');
    expect(fatura.valorCheio).toBeNull();
  });

  it('deixa de fora a linha que não contribui nada', async () => {
    await importarComRateio();

    // Nada teve baixa: o realizado do mês não tem linha nenhuma, em vez de uma lista de
    // zeros.
    const realizado = await detalhe('REALIZADO');

    expect(realizado.saidas).toEqual([]);
    expect(realizado.totalDeSaidas).toBe('0.00');

    // O repasse é entrada, e no "só meu" das entradas ele não conta: some da lista.
    const soMeu = await detalhe('SO_MEU');

    expect(soMeu.entradas).toEqual([]);
  });

  it('reúne os repasses da mesma pessoa num total que abre em cada lançamento', async () => {
    const mae = await pessoa('Mãe');
    const previa = (await analisar('bar-exemplo.csv')).json();

    await confirmar(previa, {
      mesSelecionado: '2026-08',
      cotas: {
        '175.00': [{ pessoaId: mae, valor: '87.50' }],
        '11.00': [{ pessoaId: mae, valor: '11.00' }],
      },
    });

    for (const leitura of ['PREVISTO', 'COM_ESTIMATIVAS']) {
      const composicao = await detalhe(leitura);
      const repasses = composicao.entradas.filter(
        (linha: { origem: string }) => linha.origem === 'CARD_ENTRY',
      );

      // Um único lançamento, e não um por compra.
      expect(repasses).toHaveLength(1);
      expect(repasses[0].descricao).toBe('Total da Mãe');
      expect(repasses[0].valor).toBe('98.50');
      expect(repasses[0].itens.map((item: { valor: string }) => item.valor)).toEqual([
        '87.50',
        '11.00',
      ]);
    }
  });

  it('o total reunido não muda o número do card', async () => {
    const mae = await pessoa('Mãe');
    const previa = (await analisar('bar-exemplo.csv')).json();

    await confirmar(previa, {
      mesSelecionado: '2026-08',
      cotas: {
        '175.00': [{ pessoaId: mae, valor: '87.50' }],
        '11.00': [{ pessoaId: mae, valor: '11.00' }],
      },
    });

    const dados = await dashboard();
    const composicao = await detalhe('PREVISTO');

    expect(composicao.totalDeEntradas).toBe(dados.saldoPrevisto.entradas);
  });

  it('ordena da maior contribuição para a menor', async () => {
    await importarComRateio();

    const previsto = await detalhe('PREVISTO');
    const valores = previsto.saidas.map((linha: { valor: string }) => Number(linha.valor));

    expect(valores).toEqual([...valores].sort((a: number, b: number) => b - a));
  });

  it('recusa uma leitura que não existe', async () => {
    const resposta = await app.inject({
      method: 'GET',
      url: '/dashboard/saldos/QUALQUER?mes=2026-09',
      headers: { cookie },
    });

    expect(resposta.statusCode).toBe(400);
  });
});

/**
 * Quanto do cartão ainda dá para gastar.
 *
 * É a pergunta que a planilha respondia numa coluna e o app não respondia em lugar nenhum:
 * ele dizia quanto se deve, e não quanto o cartão ainda aceita.
 */
describe('o limite do cartão', () => {
  function cartoes() {
    return app
      .inject({ method: 'GET', url: '/cartoes', headers: { cookie } })
      .then((resposta) => resposta.json());
  }

  function doTeste() {
    return cartoes().then((lista) => lista.find((item: { id: string }) => item.id === cartaoId));
  }

  async function definirLimite(valor: string | null) {
    await app.inject({
      method: 'PATCH',
      url: `/cartoes/${cartaoId}`,
      headers: { cookie },
      payload: { limite: valor },
    });
  }

  it('traz a data e a hora da última importação', async () => {
    expect((await doTeste()).ultimaImportacao).toBeNull();

    const antes = Date.now();
    const previa = (await analisar('parcelamento-agosto.csv')).json();
    await confirmar(previa, { mesSelecionado: '2026-08' });

    // Quem olha o cartão precisa saber quão novos são os números.
    const quando = new Date((await doTeste()).ultimaImportacao).getTime();
    expect(quando).toBeGreaterThanOrEqual(antes - 1000);
    expect(quando).toBeLessThanOrEqual(Date.now() + 1000);
  });

  it('fica calado quando não há limite cadastrado', async () => {
    const cartao = await doTeste();

    // Sem limite a tela não fala de limite, em vez de mostrar um zero que parece cartão
    // sem crédito.
    expect(cartao.limite).toBeNull();
    expect(cartao.disponivel).toBeNull();
  });

  it('desconta o que está em fatura aberta', async () => {
    await definirLimite('1000.00');

    const previa = (await analisar('bar-exemplo.csv')).json();
    await confirmar(previa, { mesSelecionado: '2026-08' });

    const cartao = await doTeste();

    expect(cartao.limite).toBe('1000.00');
    expect(cartao.usado).toBe('186.00');
    expect(cartao.disponivel).toBe('814.00');
  });

  it('devolve o limite quando a fatura é paga', async () => {
    await definirLimite('1000.00');

    const previa = (await analisar('bar-exemplo.csv')).json();
    await confirmar(previa, { mesSelecionado: '2026-08' });

    const contas = await app.inject({
      method: 'GET',
      url: '/lancamentos?direcao=PAYABLE&situacao=TODAS',
      headers: { cookie },
    });

    const titulo = contas.json().find((item: { origem: string }) => item.origem === 'INVOICE');

    await app.inject({
      method: 'POST',
      url: `/lancamentos/${titulo.id}/baixa`,
      headers: { cookie },
      payload: { dataDaBaixa: '2026-09-05' },
    });

    const cartao = await doTeste();

    expect(cartao.usado).toBe('0.00');
    expect(cartao.disponivel).toBe('1000.00');
  });

  /**
   * A parcela futura não é gasto do mês, mas toma limite: o banco reserva a compra
   * parcelada inteira. A assinatura projetada não toma — o banco nem a cobrou ainda.
   */
  it('a parcela futura fica fora do usado, mas desconta do disponível', async () => {
    await definirLimite('1000.00');

    const previa = (await analisar('parcelamento-agosto.csv')).json();
    await confirmar(previa, { mesSelecionado: '2026-08' });

    const cartao = await doTeste();

    // A parcela 1/3 de R$ 100 e a padaria de R$ 10 foram cobradas; as parcelas 2 e 3, não.
    expect(cartao.usado).toBe('110.00');
    // Mas elas estão contratadas, e isso aparece ao lado.
    expect(cartao.parcelasAVencer).toBe('200.00');
    // R$ 1.000 − R$ 110 cobrados − R$ 200 a vencer: é o que o app do banco mostra.
    expect(cartao.disponivel).toBe('690.00');
  });

  it('mostra o quanto passou, em vez de parar no zero', async () => {
    await definirLimite('100.00');

    const previa = (await analisar('bar-exemplo.csv')).json();
    await confirmar(previa, { mesSelecionado: '2026-08' });

    const cartao = await doTeste();

    // Cartão estourado é coisa que se precisa ver, não arredondar para zero.
    expect(cartao.disponivel).toBe('-86.00');
  });

  it('aceita apagar o limite', async () => {
    await definirLimite('1000.00');
    expect((await doTeste()).limite).toBe('1000.00');

    await definirLimite(null);

    expect((await doTeste()).limite).toBeNull();
  });
});

/**
 * De quem é o que está tomado no cartão.
 *
 * O limite responde quanto ainda dá para gastar; esta lista responde de quem é o que já foi.
 * Num cartão compartilhado as duas perguntas são diferentes, e o número do limite sozinho faz
 * parecer que aperta um mês que não é seu.
 */
describe('o cartão repartido por participante', () => {
  async function pessoa(nome: string) {
    const criada = await app.inject({
      method: 'POST',
      url: '/pessoas',
      headers: { cookie },
      payload: { nome },
    });

    return criada.json().id as string;
  }

  function doTeste() {
    return app
      .inject({ method: 'GET', url: '/cartoes', headers: { cookie } })
      .then((resposta) => resposta.json().find((item: { id: string }) => item.id === cartaoId));
  }

  it('lista cada um, você inclusive, do maior para o menor', async () => {
    const mae = await pessoa('Mãe');
    const previa = (await analisar('bar-exemplo.csv')).json();

    // R$ 175,00 divididos: R$ 120,00 da Mãe. Sobram R$ 55,00 seus, mais os R$ 11,00 inteiros.
    await confirmar(previa, {
      mesSelecionado: '2026-08',
      cotas: { '175.00': [{ pessoaId: mae, valor: '120.00' }] },
    });

    const cartao = await doTeste();

    expect(cartao.usado).toBe('186.00');
    expect(
      cartao.partes.map((parte: { nome: string; valor: string; sua: boolean }) => [
        parte.nome,
        parte.valor,
        parte.sua,
      ]),
    ).toEqual([
      ['Mãe', '120.00', false],
      ['Ana', '66.00', true],
    ]);
  });

  it('a soma das partes é o que está tomado', async () => {
    const mae = await pessoa('Mãe');
    const bruno = await pessoa('Bruno');
    const previa = (await analisar('bar-exemplo.csv')).json();

    await confirmar(previa, {
      mesSelecionado: '2026-08',
      cotas: {
        '175.00': [
          { pessoaId: mae, valor: '100.00' },
          { pessoaId: bruno, valor: '50.00' },
        ],
      },
    });

    const cartao = await doTeste();

    const soma = cartao.partes.reduce(
      (total: number, parte: { valor: string }) => total + Math.round(Number(parte.valor) * 100),
      0,
    );

    expect(soma).toBe(Math.round(Number(cartao.usado) * 100));
  });

  it('não reparte o cartão que ninguém dividiu', async () => {
    const previa = (await analisar('bar-exemplo.csv')).json();
    await confirmar(previa, { mesSelecionado: '2026-08' });

    // Uma lista de um item só para dizer que o cartão é todo seu é ruído.
    expect((await doTeste()).partes).toEqual([]);
  });

  it('a fatura paga sai da divisão junto com o limite', async () => {
    const mae = await pessoa('Mãe');
    const previa = (await analisar('bar-exemplo.csv')).json();

    await confirmar(previa, {
      mesSelecionado: '2026-08',
      cotas: { '175.00': [{ pessoaId: mae, valor: '120.00' }] },
    });

    const contas = await app.inject({
      method: 'GET',
      url: '/lancamentos?direcao=PAYABLE&situacao=TODAS',
      headers: { cookie },
    });

    const titulo = contas.json().find((item: { origem: string }) => item.origem === 'INVOICE');

    await app.inject({
      method: 'POST',
      url: `/lancamentos/${titulo.id}/baixa`,
      headers: { cookie },
      payload: { dataDaBaixa: '2026-08-05' },
    });

    const cartao = await doTeste();

    // Quitada, ela deixa de tomar limite de todo mundo.
    expect(cartao.usado).toBe('0.00');
    expect(cartao.partes).toEqual([]);
  });
});

/**
 * Compras novas da mesma loja não são parcelas de compras antigas.
 *
 * "Mp *Lojinha - Parcela 1/6" de R$ 190,55 tem a mesma descrição e o mesmo total de parcelas
 * que "Parcela 4/6" de R$ 86,15, e são compras diferentes. Casadas só por descrição e total,
 * a parcela nova ia para uma fatura antiga, sobrescrevia o lançamento de outra compra ou
 * ficava sem lançamento — e a fatura de outubro fechava R$ 240,97 abaixo do extrato.
 */
describe('parcelas novas da mesma loja de parcelamentos que já existem', () => {
  async function prepararOFluxo() {
    const setembro = (await analisar('lojinha-setembro.csv', cookie, cartaoId, '2026-09')).json();
    await confirmar(setembro, { mesSelecionado: '2026-09' });

    const parcial = (
      await analisar('lojinha-outubro-parcial.csv', cookie, cartaoId, '2026-10')
    ).json();
    await confirmar(parcial, { mesSelecionado: '2026-10' });

    return (await analisar('lojinha-outubro.csv', cookie, cartaoId, '2026-10')).json();
  }

  it('reconhece só as parcelas de valor igual e trata o resto como compra nova', async () => {
    const previa = await prepararOFluxo();

    const conhecidas = previa.parcelamentosAnteriores.map(
      (linha: { parcelaNumero: number; valor: string }) => `${linha.parcelaNumero}:${linha.valor}`,
    );
    const novas = previa.novosParcelamentos.map(
      (linha: { parcelaNumero: number; valor: string }) => `${linha.parcelaNumero}:${linha.valor}`,
    );

    expect(conhecidas.sort()).toEqual(['1:111.36', '2:140.00', '5:86.15']);
    expect(novas.sort()).toEqual(['1:19.77', '1:190.55', '1:30.65']);
  });

  it('faz a fatura de outubro fechar com o extrato, sem mexer em setembro', async () => {
    const previa = await prepararOFluxo();

    expect(previa.totalDoExtrato).toBe('578.48');

    const resposta = await confirmar(previa, { mesSelecionado: '2026-10' });
    expect(resposta.statusCode).toBe(201);

    const outubro = await app.prisma.invoiceEntry.findMany({
      where: { invoice: { cardId: cartaoId, referenceMonth: '2026-10' }, projected: false },
      select: { amount: true },
    });

    const soma = outubro.reduce((total, item) => total + Number(item.amount), 0);
    expect(soma.toFixed(2)).toBe('578.48');

    // A parcela 1/3 de R$ 140,00 de setembro continua sendo o que era.
    const setembro = await app.prisma.invoiceEntry.findFirst({
      where: {
        invoice: { cardId: cartaoId, referenceMonth: '2026-09' },
        installmentNumber: 1,
        installmentTotal: 3,
      },
      select: { amount: true },
    });

    expect(setembro?.amount.toString()).toBe('140');
  });

  it('projeta as parcelas seguintes de cada compra nova', async () => {
    const previa = await prepararOFluxo();
    await confirmar(previa, { mesSelecionado: '2026-10' });

    const projetadas = await app.prisma.invoiceEntry.findMany({
      where: {
        invoice: { cardId: cartaoId },
        projected: true,
        amount: { in: ['190.55', '30.65', '19.77'] },
      },
      select: { amount: true },
    });

    // 1/6 projeta 5, 1/4 projeta 3 e 1/3 projeta 2.
    expect(projetadas).toHaveLength(10);
  });
});

/**
 * O que a importação deixa nos meses que o arquivo não é.
 *
 * Os testes de parcela olhavam só a fatura importada. O defeito que apareceu na tela estava
 * nas outras: um lançamento realizado esquecido em novembro somava ao "gasto no cartão", e a
 * mesma parcela projetada duas vezes inflava a fatura seguinte.
 */
describe('as faturas dos meses seguintes depois de importar', () => {
  it('não deixa lançamento realizado em fatura de mês que ainda não chegou', async () => {
    const setembro = (await analisar('lojinha-setembro.csv', cookie, cartaoId, '2026-09')).json();
    await confirmar(setembro, { mesSelecionado: '2026-09' });

    const parcial = (
      await analisar('lojinha-outubro-parcial.csv', cookie, cartaoId, '2026-10')
    ).json();
    await confirmar(parcial, { mesSelecionado: '2026-10' });

    const outubro = (await analisar('lojinha-outubro.csv', cookie, cartaoId, '2026-10')).json();
    await confirmar(outubro, { mesSelecionado: '2026-10' });

    const adiante = await app.prisma.invoiceEntry.findMany({
      where: { invoice: { cardId: cartaoId, referenceMonth: { gt: '2026-10' } }, projected: false },
      select: { description: true, amount: true },
    });

    expect(adiante).toEqual([]);
  });

  it('o gasto do cartão é a soma do realizado das faturas em aberto', async () => {
    const setembro = (await analisar('lojinha-setembro.csv', cookie, cartaoId, '2026-09')).json();
    await confirmar(setembro, { mesSelecionado: '2026-09' });

    const outubro = (await analisar('lojinha-outubro.csv', cookie, cartaoId, '2026-10')).json();
    await confirmar(outubro, { mesSelecionado: '2026-10' });

    const realizado = await app.prisma.invoiceEntry.findMany({
      where: { invoice: { cardId: cartaoId }, projected: false },
      select: { amount: true },
    });

    const esperado = realizado.reduce((total, item) => total + Number(item.amount), 0);

    const lista = await app.inject({ method: 'GET', url: '/cartoes', headers: { cookie } });
    const cartao = lista.json().find((item: { id: string }) => item.id === cartaoId);

    expect(Number(cartao.usado).toFixed(2)).toBe(esperado.toFixed(2));
  });

  /**
   * Dado antigo: a parcela 5/6 de R$ 53,85 ficou ligada ao plano de R$ 86,15, com a 6/6 já
   * projetada. Com a regra por valor a 5/6 vira um plano próprio, e ele projetava a 6/6 outra
   * vez — a fatura de novembro ganhava R$ 53,85 a mais.
   */
  it('não projeta de novo a parcela que a fatura já tem, mesmo de outro plano', async () => {
    const setembro = (
      await analisar('lojinha-legado-setembro.csv', cookie, cartaoId, '2026-09')
    ).json();
    await confirmar(setembro, { mesSelecionado: '2026-09' });

    const plano = await app.prisma.installment.findFirstOrThrow({
      where: { cardId: cartaoId },
      select: { id: true },
    });
    const novembro = await app.prisma.invoice.findFirstOrThrow({
      where: { cardId: cartaoId, referenceMonth: '2026-11' },
      select: { id: true },
    });

    await app.prisma.invoiceEntry.create({
      data: {
        invoiceId: novembro.id,
        date: new Date('2026-11-09'),
        description: 'Mp *Lojinha - Parcela 6/6',
        amount: '53.85',
        installmentNumber: 6,
        installmentTotal: 6,
        installmentId: plano.id,
        projected: true,
        dedupeHash: 'legado-53-85',
      },
    });

    const outubro = (
      await analisar('lojinha-legado-outubro.csv', cookie, cartaoId, '2026-10')
    ).json();
    const resposta = await confirmar(outubro, { mesSelecionado: '2026-10' });
    expect(resposta.statusCode).toBe(201);

    const seis = await app.prisma.invoiceEntry.findMany({
      where: {
        invoice: { cardId: cartaoId, referenceMonth: '2026-11' },
        installmentNumber: 6,
        amount: '53.85',
      },
    });

    expect(seis).toHaveLength(1);
  });
});

/**
 * Parcelamentos da mesma loja que só se distinguem pelo valor.
 *
 * O banco varia a parcela em centavos entre o que projetamos e o que cobra, e a data do
 * extrato quase nunca é a da projeção. A regra tem de tolerar isso e, ainda assim, não juntar
 * compras diferentes.
 */
describe('parcelamentos de valores diferentes na mesma loja', () => {
  async function importar(arquivo: string, mes: string) {
    const previa = (await analisar(arquivo, cookie, cartaoId, mes)).json();
    const resposta = await confirmar(previa, { mesSelecionado: mes });

    return { previa, resposta };
  }

  const valoresDeOutubro = async () =>
    (
      await app.prisma.invoiceEntry.findMany({
        where: { invoice: { cardId: cartaoId, referenceMonth: '2026-10' }, projected: false },
        select: { amount: true },
      })
    )
      .map((item) => item.amount.toFixed(2))
      .sort();

  it('trata cada valor como uma compra e projeta as parcelas de cada uma', async () => {
    const { previa } = await importar('valores-setembro.csv', '2026-09');

    expect(previa.novosParcelamentos).toHaveLength(3);
    expect(await app.prisma.installment.count({ where: { cardId: cartaoId } })).toBe(3);

    const projetadas = await app.prisma.invoiceEntry.findMany({
      where: { invoice: { cardId: cartaoId }, projected: true },
      select: { amount: true },
    });

    // Duas parcelas seguintes para cada uma das três compras.
    expect(projetadas).toHaveLength(6);
  });

  it('reconhece a parcela cobrada com centavos a mais ou a menos e com outra data', async () => {
    await importar('valores-setembro.csv', '2026-09');

    const { previa, resposta } = await importar('valores-outubro-centavos.csv', '2026-10');

    expect(previa.parcelamentosAnteriores).toHaveLength(3);
    expect(previa.novosParcelamentos).toHaveLength(0);
    expect(resposta.json().parcelasConfirmadas).toBe(3);

    // Nenhum plano novo: a parcela de R$ 100,01 é a de R$ 100,00 que o banco arredondou.
    expect(await app.prisma.installment.count({ where: { cardId: cartaoId } })).toBe(3);
    expect(await valoresDeOutubro()).toEqual(['100.01', '249.99', '47.90']);

    // A data é a do extrato, e não a da projeção.
    const cem = await app.prisma.invoiceEntry.findFirstOrThrow({
      where: { invoice: { cardId: cartaoId, referenceMonth: '2026-10' }, amount: '100.01' },
      select: { date: true },
    });
    expect(cem.date.toISOString().slice(0, 10)).toBe('2026-10-05');
  });

  it('compra nova igual à de um plano conhecido não vai para a fatura do mês anterior', async () => {
    await importar('compra-repetida-setembro.csv', '2026-09');

    // Outubro traz a parcela 2/2 do plano de setembro e uma compra nova, 1/2, com a mesma
    // descrição, valor e total. Um extrato não traz duas parcelas da mesma compra.
    const { previa } = await importar('compra-repetida-outubro.csv', '2026-10');

    expect(previa.parcelamentosAnteriores).toHaveLength(1);
    expect(previa.parcelamentosAnteriores[0].parcelaNumero).toBe(2);
    expect(previa.novosParcelamentos).toHaveLength(1);
    expect(previa.novosParcelamentos[0].parcelaNumero).toBe(1);

    // A fatura de outubro fecha com o arquivo: R$ 40,00, e setembro não ganha parcela.
    expect(previa.totalDaFatura).toBe('40.00');
    expect(previa.totalDoExtrato).toBe('40.00');

    const emSetembro = await app.prisma.invoiceEntry.count({
      where: { invoice: { cardId: cartaoId, referenceMonth: '2026-09' } },
    });

    expect(emSetembro).toBe(1);
  });

  it('importar o mesmo arquivo de novo não duplica nada', async () => {
    await importar('valores-setembro.csv', '2026-09');
    await importar('valores-outubro-centavos.csv', '2026-10');

    const antes = await app.prisma.invoiceEntry.count({ where: { invoice: { cardId: cartaoId } } });

    await importar('valores-outubro-centavos.csv', '2026-10');

    const depois = await app.prisma.invoiceEntry.count({
      where: { invoice: { cardId: cartaoId } },
    });

    expect(depois).toBe(antes);
    expect(await app.prisma.installment.count({ where: { cardId: cartaoId } })).toBe(3);
  });

  it('não junta ao plano uma parcela de valor muito diferente', async () => {
    await importar('valores-setembro.csv', '2026-09');

    // R$ 150 está longe de R$ 100, R$ 250 e R$ 47,90: é uma compra que já vinha em curso.
    const { previa } = await importar('valores-outubro-fora.csv', '2026-10');

    expect(previa.parcelamentosAnteriores).toHaveLength(0);
    expect(previa.novosParcelamentos).toHaveLength(1);
    expect(await app.prisma.installment.count({ where: { cardId: cartaoId } })).toBe(4);
  });

  it('com valores próximos, cada parcela vai para o plano do seu próprio valor', async () => {
    await importar('proximos-setembro.csv', '2026-09');

    // O arquivo de outubro vem na ordem inversa da de setembro.
    const { previa } = await importar('proximos-outubro.csv', '2026-10');

    expect(previa.parcelamentosAnteriores).toHaveLength(2);
    expect(previa.novosParcelamentos).toHaveLength(0);

    const parcelas = await app.prisma.invoiceEntry.findMany({
      where: { invoice: { cardId: cartaoId, referenceMonth: '2026-10' }, projected: false },
      select: { amount: true, installment: { select: { amount: true } } },
    });

    expect(parcelas).toHaveLength(2);
    // Cada uma continua no plano do valor dela: trocadas, R$ 100 ficaria no plano de R$ 103.
    for (const parcela of parcelas) {
      expect(parcela.amount.toFixed(2)).toBe(parcela.installment!.amount.toFixed(2));
    }
  });
});

/**
 * A parcela do extrato que o plano conhece mas a fatura não tem.
 *
 * Era pulada em silêncio: o arquivo trazia a parcela, a fatura ficava abaixo dele e nenhuma
 * linha apontava a culpada — a diferença de R$ 193,85 em novembro.
 */
describe('parcela de plano conhecido sem lançamento na fatura', () => {
  it('cria o lançamento que falta e deixa a fatura bater com o extrato', async () => {
    const setembro = (await analisar('lojinha-setembro.csv', cookie, cartaoId, '2026-09')).json();
    await confirmar(setembro, { mesSelecionado: '2026-09' });

    // A projeção da 3/3 de R$ 140,00 não existe: foi apagada, ou nunca foi criada.
    await app.prisma.invoiceEntry.deleteMany({
      where: {
        invoice: { cardId: cartaoId, referenceMonth: '2026-11' },
        installmentNumber: 3,
        installmentTotal: 3,
      },
    });

    const previa = (await analisar('lojinha-terceira.csv', cookie, cartaoId, '2026-11')).json();

    expect(previa.parcelamentosAnteriores).toHaveLength(1);
    expect(previa.parcelamentosAnteriores[0].lancamentoId).toBeNull();
    // A prévia já conta a parcela que vai entrar: sem isso a tela acusava a diferença.
    expect(previa.totalDaFatura).toBe(previa.totalDoExtrato);

    await confirmar(previa, { mesSelecionado: '2026-11' });

    const novembro = await app.prisma.invoiceEntry.findMany({
      where: { invoice: { cardId: cartaoId, referenceMonth: '2026-11' }, projected: false },
      select: { amount: true, installmentNumber: true },
    });

    expect(novembro).toHaveLength(1);
    expect(novembro[0]!.amount.toFixed(2)).toBe('140.00');
  });

  it('confirma a parcela que dados antigos ligaram ao plano de outra compra', async () => {
    const setembro = (
      await analisar('lojinha-legado-setembro.csv', cookie, cartaoId, '2026-09')
    ).json();
    await confirmar(setembro, { mesSelecionado: '2026-09' });

    const plano = await app.prisma.installment.findFirstOrThrow({
      where: { cardId: cartaoId },
      select: { id: true },
    });
    const novembroFatura = await app.prisma.invoice.findFirstOrThrow({
      where: { cardId: cartaoId, referenceMonth: '2026-11' },
      select: { id: true },
    });

    // Dado antigo: a 6/6 de R$ 53,85 está ligada ao plano de R$ 86,15.
    await app.prisma.invoiceEntry.create({
      data: {
        invoiceId: novembroFatura.id,
        date: new Date('2026-11-09'),
        description: 'Mp *Lojinha - Parcela 6/6',
        amount: '53.85',
        installmentNumber: 6,
        installmentTotal: 6,
        installmentId: plano.id,
        projected: true,
        dedupeHash: 'legado-6-6-53-85',
      },
    });

    // Outubro vem antes: a 5/6 de R$ 86,15 é a conhecida e a de R$ 53,85 vira plano próprio.
    const outubro = (
      await analisar('lojinha-legado-outubro.csv', cookie, cartaoId, '2026-10')
    ).json();
    await confirmar(outubro, { mesSelecionado: '2026-10' });

    const previa = (
      await analisar('lojinha-legado-novembro.csv', cookie, cartaoId, '2026-11')
    ).json();

    // As duas acham o lançamento que já está na fatura, mesmo uma delas sendo de outro plano.
    expect(previa.parcelamentosAnteriores).toHaveLength(2);
    expect(
      previa.parcelamentosAnteriores.every((linha: { lancamentoId: string | null }) =>
        Boolean(linha.lancamentoId),
      ),
    ).toBe(true);

    await confirmar(previa, { mesSelecionado: '2026-11' });

    const novembro = await app.prisma.invoiceEntry.findMany({
      where: {
        invoice: { cardId: cartaoId, referenceMonth: '2026-11' },
        installmentNumber: 6,
      },
      select: { amount: true, projected: true },
    });

    expect(novembro.map((item) => item.amount.toFixed(2)).sort()).toEqual(['53.85', '86.15']);
    expect(novembro.every((item) => !item.projected)).toBe(true);
  });
});

describe('cartão no espaço da família', () => {
  /** Põe um segundo usuário como membro do espaço da Ana, com a ficha dele lá dentro. */
  async function membroNoEspacoDaAna(email: string, nome: string) {
    const { usuario } = await criarUsuario(app, { email, nome });
    const cartao = await app.prisma.creditCard.findUniqueOrThrow({ where: { id: cartaoId } });

    await app.prisma.member.create({
      data: { spaceId: cartao.spaceId, userId: usuario.id, role: 'EDITOR' },
    });
    await app.prisma.person.create({
      data: { name: nome, ownerId: usuario.id, spaceId: cartao.spaceId, userId: usuario.id },
    });

    return {
      usuario,
      espacoId: cartao.spaceId,
      headers: { cookie: await logar(app, email), 'x-espaco': cartao.spaceId },
    };
  }

  it('usuário de outro espaço não lista, não abre e não importa no cartão alheio', async () => {
    await criarUsuario(app, { email: 'bruno@exemplo.com', nome: 'Bruno' });
    const outro = await logar(app, 'bruno@exemplo.com');

    const lista = await app.inject({ method: 'GET', url: '/cartoes', headers: { cookie: outro } });
    expect(lista.statusCode).toBe(200);
    expect(lista.json()).toEqual([]);

    const faturas = await app.inject({
      method: 'GET',
      url: `/cartoes/${cartaoId}/faturas`,
      headers: { cookie: outro },
    });
    expect(faturas.statusCode).toBe(404);

    const previa = await analisar('nubank-agosto.csv', outro);
    expect(previa.statusCode).toBe(404);
  });

  it('membro do mesmo espaço só vê o cartão do titular depois da liberação', async () => {
    const previaDaAna = (await analisar('nubank-agosto.csv')).json();
    await confirmar(previaDaAna, { mesSelecionado: '2026-08' });
    const fatura = await app.prisma.invoice.findFirstOrThrow({ where: { cardId: cartaoId } });

    const carla = await membroNoEspacoDaAna('carla@exemplo.com', 'Carla');

    // Estar na mesma casa não basta: cartão é coisa com autor, e é privado por padrão.
    const semLiberacao = await app.inject({
      method: 'GET',
      url: '/cartoes',
      headers: carla.headers,
    });
    expect(semLiberacao.statusCode).toBe(200);
    expect(semLiberacao.json()).toEqual([]);

    const faturaSemLiberacao = await app.inject({
      method: 'GET',
      url: `/faturas/${fatura.id}`,
      headers: carla.headers,
    });
    expect(faturaSemLiberacao.statusCode).toBe(404);

    const { headers: cabecalhoMultipart, payload } = corpoMultipart('nubank-agosto.csv');
    const importarSemLiberacao = await app.inject({
      method: 'POST',
      url: `/cartoes/${cartaoId}/importacoes/previa`,
      headers: { ...cabecalhoMultipart, ...carla.headers },
      payload,
    });
    expect(importarSemLiberacao.statusCode).toBe(404);

    const ana = await app.prisma.user.findUniqueOrThrow({ where: { email: 'ana@exemplo.com' } });
    await app.prisma.viewGrant.create({
      data: { spaceId: carla.espacoId, fromUserId: ana.id, toUserId: carla.usuario.id },
    });

    const comLiberacao = await app.inject({
      method: 'GET',
      url: '/cartoes',
      headers: carla.headers,
    });
    expect(comLiberacao.statusCode).toBe(200);
    expect(comLiberacao.json().map((cartao: { id: string }) => cartao.id)).toEqual([cartaoId]);

    const faturaComLiberacao = await app.inject({
      method: 'GET',
      url: `/faturas/${fatura.id}`,
      headers: carla.headers,
    });
    expect(faturaComLiberacao.statusCode).toBe(200);

    // A Ana continua sem ver o que a Carla cadastra: a liberação é de mão única.
    const cartaoDaCarla = await app.inject({
      method: 'POST',
      url: '/cartoes',
      headers: carla.headers,
      payload: { nome: 'Da Carla', diaDeFechamento: 10, diaDeVencimento: 20, compartilhado: false },
    });
    expect(cartaoDaCarla.statusCode).toBe(201);

    const listaDaAna = await app.inject({ method: 'GET', url: '/cartoes', headers: { cookie } });
    expect(listaDaAna.json().map((cartao: { id: string }) => cartao.id)).toEqual([cartaoId]);
  });

  it('rateio aceita pessoa cadastrada por outro membro do espaço', async () => {
    const carla = await membroNoEspacoDaAna('carla@exemplo.com', 'Carla');
    const fichaDaCarla = await app.prisma.person.findFirstOrThrow({
      where: { userId: carla.usuario.id, spaceId: carla.espacoId },
    });

    const previa = (await analisar('nubank-agosto.csv')).json();
    await confirmar(previa, { mesSelecionado: '2026-08' });
    const lancamento = await app.prisma.invoiceEntry.findFirstOrThrow({
      where: { invoice: { cardId: cartaoId }, amount: { gt: 0 } },
    });

    const resposta = await app.inject({
      method: 'PUT',
      url: `/lancamentos/${lancamento.id}/rateio`,
      headers: { cookie },
      payload: { modo: 'IGUAL', pessoaIds: [fichaDaCarla.id], incluirVoce: true },
    });

    expect(resposta.statusCode).toBe(200);
  });
});

/**
 * Compra parcelada dividida na fatura: a divisão vai também para as parcelas futuras.
 *
 * Antes, dividir a 1/3 com o Bruno deixava a 2/3 e a 3/3 inteiras com o titular, e o
 * Bruno via só uma parcela da compra.
 */
describe('rateio de compra parcelada', () => {
  async function bruno() {
    const resposta = await app.inject({
      method: 'POST',
      url: '/pessoas',
      headers: { cookie },
      payload: { nome: 'Bruno' },
    });
    return resposta.json().id as string;
  }

  async function parcelas() {
    return app.prisma.invoiceEntry.findMany({
      where: { installmentId: { not: null } },
      select: {
        id: true,
        installmentNumber: true,
        projected: true,
        cotas: { select: { personId: true, amount: true } },
      },
      orderBy: { installmentNumber: 'asc' },
    });
  }

  it('dividir a parcela do mês leva a divisão às parcelas futuras', async () => {
    const pessoaId = await bruno();
    const agosto = (await analisar('parcelamento-agosto.csv')).json();
    await confirmar(agosto, { mesSelecionado: '2026-08' });

    const [primeira] = await parcelas();
    const resposta = await app.inject({
      method: 'PUT',
      url: `/lancamentos/${primeira!.id}/rateio`,
      headers: { cookie },
      payload: { modo: 'VALORES', cotas: [{ pessoaId, valor: '40.00' }] },
    });
    expect(resposta.statusCode).toBe(200);

    const depois = await parcelas();
    expect(depois).toHaveLength(3);
    for (const parcela of depois) {
      expect(parcela.cotas).toEqual([{ personId: pessoaId, amount: expect.anything() }]);
      expect(parcela.cotas[0]!.amount.toString()).toBe('40');
    }

    // Cada parcela futura vira uma cobrança contra o Bruno, no mês dela.
    const cobrancas = await app.prisma.obligation.count({
      where: { originType: 'CARD_ENTRY', status: { not: 'CANCELLED' } },
    });
    expect(cobrancas).toBe(3);

    // Desfazer a divisão desfaz nas futuras também.
    await app.inject({
      method: 'PUT',
      url: `/lancamentos/${primeira!.id}/rateio`,
      headers: { cookie },
      payload: { modo: 'VALORES', cotas: [] },
    });
    expect((await parcelas()).every((parcela) => parcela.cotas.length === 0)).toBe(true);
  });

  it('o preenchimento das compras antigas completa só a parcela futura sem divisão', async () => {
    const pessoaId = await bruno();
    const agosto = (await analisar('parcelamento-agosto.csv')).json();
    await confirmar(agosto, { mesSelecionado: '2026-08' });

    // Como era antes da correção: a cota só na parcela do mês.
    const [primeira, segunda, terceira] = await parcelas();
    await app.prisma.entryShare.create({
      data: { entryId: primeira!.id, personId: pessoaId, amount: '40.00' },
    });
    // A 3ª foi dividida de outro jeito de propósito, e precisa continuar assim.
    await app.prisma.entryShare.create({
      data: { entryId: terceira!.id, personId: pessoaId, amount: '10.00' },
    });

    const { completarParcelasFuturas } = await import('../src/modules/cards/parcelas-futuras.js');
    expect(await completarParcelasFuturas(app.prisma)).toBe(1);
    // Rodar de novo não acha mais nada.
    expect(await completarParcelasFuturas(app.prisma)).toBe(0);

    const depois = await parcelas();
    expect(depois.find((p) => p.id === segunda!.id)!.cotas[0]!.amount.toString()).toBe('40');
    expect(depois.find((p) => p.id === terceira!.id)!.cotas[0]!.amount.toString()).toBe('10');
    // A 2ª ganhou a cobrança contra o Bruno.
    expect(
      await app.prisma.obligation.count({
        where: { originType: 'CARD_ENTRY', status: { not: 'CANCELLED' } },
      }),
    ).toBe(1);
  });
});
