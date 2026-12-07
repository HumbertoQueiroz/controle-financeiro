import { afterEach, describe, expect, it, vi } from 'vitest';
import { baixarCsv } from './exportar-csv';

/**
 * O conteúdo que sai é testado pelo `Blob` que o navegador recebe.
 *
 * O que importa aqui não é o download em si — é o **formato**: o Excel em português só lê a
 * planilha direito com ponto e vírgula, BOM e vírgula decimal, e cada um desses três falha de
 * um jeito diferente e silencioso quando some.
 */
function conteudoGerado(cabecalhos: string[], linhas: (string | number | null)[][]): string {
  let capturado = '';

  // O `Blob` do jsdom não tem `.text()`, e de qualquer forma o que interessa aqui é o texto
  // exato que entregamos ao navegador — capturá-lo no construtor testa isso direto.
  class BlobDeTeste {
    constructor(partes: string[]) {
      capturado = partes.join('');
    }
  }

  vi.stubGlobal('Blob', BlobDeTeste);
  vi.stubGlobal('URL', { createObjectURL: () => 'blob:teste', revokeObjectURL: () => {} });
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});

  baixarCsv('teste', cabecalhos, linhas);

  return capturado;
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('exportar para o Excel', () => {
  it('separa por ponto e vírgula', () => {
    const conteudo = conteudoGerado(['A', 'B'], [['um', 'dois']]);

    // Vírgula como separador partiria `1.234,56` em duas colunas no Excel em português.
    expect(conteudo).toContain('"A";"B"');
    expect(conteudo).toContain('"um";"dois"');
  });

  it('começa com o BOM, senão o acento quebra', () => {
    const conteudo = conteudoGerado(['Cartão'], [['Alimentação']]);

    // Sem ele o Excel lê como ANSI e "Cartão" abre como "CartÃ£o".
    expect(conteudo.charCodeAt(0)).toBe(0xfeff);
  });

  it('escreve número com vírgula decimal e sem aspas', () => {
    const conteudo = conteudoGerado(['Valor'], [[1234.5]]);

    // Com ponto decimal o Excel trata a célula como texto, e somar a coluna deixa de
    // funcionar — que é a primeira coisa que alguém faz ao abrir a planilha.
    expect(conteudo).toContain('1234,50');
    expect(conteudo).not.toContain('"1234,50"');
  });

  it('protege o ponto e vírgula que vem dentro da descrição', () => {
    const conteudo = conteudoGerado(['Descrição'], [['MP *LOJINHA; LTDA']]);

    expect(conteudo).toContain('"MP *LOJINHA; LTDA"');
  });

  it('dobra as aspas que vêm no texto', () => {
    const conteudo = conteudoGerado(['Descrição'], [['Estorno de "Mp *Lojavirtual"']]);

    expect(conteudo).toContain('"Estorno de ""Mp *Lojavirtual"""');
  });

  it('deixa a célula vazia quando não há valor', () => {
    const conteudo = conteudoGerado(['A', 'B'], [['um', null]]);

    expect(conteudo.split('\r\n')[1]).toBe('"um";');
  });
});
