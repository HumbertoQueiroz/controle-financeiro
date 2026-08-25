import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { limparBanco } from './db.js';
import { criarApp, criarUsuario, logar, type App } from './helpers.js';

const fixtures = resolve(dirname(fileURLToPath(import.meta.url)), 'fixtures/csv');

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
  const conteudo = readFileSync(resolve(fixtures, nomeDoArquivo));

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
      pagamentos: previa.pagamentos.map((linha) => ({
        chave: linha.chave,
        data: linha.data,
        descricao: linha.descricao,
        valor: linha.valor,
        fatura: opcoes.faturaDoPagamento ?? linha.faturaSugerida,
        acao: opcoes.acaoDoPagamento ?? linha.acaoSugerida,
      })),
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
    expect(fatura.closingDate.toISOString().slice(0, 10)).toBe('2026-08-25');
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
    // Só a parcela que veio do extrato conta como paga; as projetadas ainda não aconteceram.
    expect(parcelamento.parcelasPagas).toBe(1);
    expect(parcelamento.restante).toBe('809.10');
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
  it('separa o que veio do extrato do que ainda é projeção', async () => {
    // O fixture de parcelamento lança a parcela do extrato e projeta as seguintes.
    const previa = (await analisar('brasileiro-com-pagamento.csv')).json();
    await confirmar(previa, { mesSelecionado: '2026-08' });

    const faturas = await app.inject({
      method: 'GET',
      url: `/cartoes/${cartaoId}/faturas`,
      headers: { cookie },
    });

    const agosto = faturas
      .json()
      .find((f: { mesDeReferencia: string }) => f.mesDeReferencia === '2026-08');
    const setembro = faturas
      .json()
      .find((f: { mesDeReferencia: string }) => f.mesDeReferencia === '2026-09');

    // Agosto veio do extrato; setembro é só a parcela projetada. Um total único faria a
    // fatura de setembro parecer cobrança confirmada.
    expect(paraNumero(agosto.totalPrevisto)).toBe(0);
    expect(paraNumero(agosto.totalRealizado)).toBeGreaterThan(0);
    expect(paraNumero(setembro.totalRealizado)).toBe(0);
    expect(paraNumero(setembro.totalPrevisto)).toBeGreaterThan(0);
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
