import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import type { ItemDoRelatorio, Relatorio } from '@controle/shared';
import { ROTULO_DA_FORMA_DE_PAGAMENTO, formatarValor } from '@controle/shared';
import { formatarData } from '@/lib/utils';

const ROTULO_DA_SITUACAO: Record<ItemDoRelatorio['status'], string> = {
  OPEN: 'Em aberto',
  PARTIAL: 'Parcial',
  SETTLED: 'Quitada',
  CANCELLED: 'Cancelada',
};

const ROTULO_DA_ORIGEM: Record<ItemDoRelatorio['origem'], string> = {
  INVOICE: 'Fatura',
  CARD_ENTRY: 'Repasse',
  GROUP_EXPENSE: 'Rateio',
  RECURRENCE: 'Recorrente',
  MANUAL: 'Manual',
};

/**
 * O relatório como arquivo PDF, montado no próprio navegador.
 *
 * No navegador, e não na API: os dados já estão na tela, e gerar no servidor pediria uma
 * dependência de renderização pesada no Railway só para devolver o que o cliente já tem.
 * O arquivo leva os filtros no cabeçalho — um PDF solto, sem dizer de que período e de
 * quem, é uma tabela que ninguém sabe ler uma semana depois.
 */
export function gerarPdfDoRelatorio(
  relatorio: Relatorio,
  formato: 'SIMPLIFICADO' | 'ANALITICO',
  filtros: string[],
) {
  const analitico = formato === 'ANALITICO';
  // Paisagem no analítico: onze colunas não cabem em pé sem quebrar cada valor em duas linhas.
  const pdf = new jsPDF({
    unit: 'pt',
    format: 'a4',
    orientation: analitico ? 'landscape' : 'portrait',
  });
  const margem = 40;
  let y = margem;

  pdf.setFont('helvetica', 'bold').setFontSize(16).text('Peculium — Relatório', margem, y);
  y += 18;
  pdf.setFont('helvetica', 'normal').setFontSize(10).setTextColor(90);
  pdf.text(relatorio.dono, margem, y);
  y += 14;

  for (const linha of filtros) {
    pdf.text(linha, margem, y);
    y += 13;
  }

  pdf.text(`Gerado em ${new Date().toLocaleString('pt-BR')}`, margem, y);
  y += 20;
  pdf.setTextColor(0);

  const blocos = [
    { titulo: 'A pagar', bloco: relatorio.aPagar },
    { titulo: 'A receber', bloco: relatorio.aReceber },
  ];

  for (const { titulo, bloco } of blocos) {
    if (!bloco) continue;

    pdf.setFont('helvetica', 'bold').setFontSize(12);
    pdf.text(`${titulo} — ${formatarValor(bloco.total)}`, margem, y);

    autoTable(pdf, {
      startY: y + 8,
      margin: { left: margem, right: margem },
      head: [analitico ? CABECALHO_ANALITICO : CABECALHO_SIMPLIFICADO],
      body: bloco.itens.length
        ? bloco.itens.map(analitico ? linhaAnalitica : linhaSimplificada)
        : [
            [
              {
                content: 'Nada neste filtro',
                colSpan: (analitico ? CABECALHO_ANALITICO : CABECALHO_SIMPLIFICADO).length,
              },
            ],
          ],
      styles: { fontSize: analitico ? 8 : 9, cellPadding: 4 },
      headStyles: { fillColor: [79, 70, 229] },
      columnStyles: analitico
        ? {
            0: { cellWidth: 150 },
            8: { halign: 'right' },
            9: { halign: 'right' },
            10: { halign: 'right' },
          }
        : { 4: { halign: 'right' } },
    });

    y = (pdf as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable.finalY + 24;
  }

  // Os totalizadores no fim, como num extrato.
  if (y > pdf.internal.pageSize.getHeight() - 90) {
    pdf.addPage();
    y = margem;
  }
  pdf.setFont('helvetica', 'bold').setFontSize(12).text('Totais', margem, y);
  y += 16;
  pdf.setFont('helvetica', 'normal').setFontSize(10);
  for (const { titulo, bloco } of blocos) {
    if (!bloco) continue;
    const contas = `${bloco.quantidade} ${bloco.quantidade === 1 ? 'conta' : 'contas'}`;
    pdf.text(`${titulo} (${contas}): ${formatarValor(bloco.total)}`, margem, y);
    y += 14;
  }
  if (relatorio.saldo !== null) {
    pdf.setFont('helvetica', 'bold');
    pdf.text(`Saldo final: ${formatarValor(relatorio.saldo)}`, margem, y + 4);
  }

  pdf.save(
    `relatorio-${analitico ? 'analitico' : 'simplificado'}-peculium-${new Date().toISOString().slice(0, 10)}.pdf`,
  );
}

const CABECALHO_SIMPLIFICADO = ['Descrição', 'Com quem', 'Origem', 'Vence', 'Valor'];

const CABECALHO_ANALITICO = [
  'Descrição / observação',
  'Com quem',
  'Categoria',
  'Forma',
  'Origem',
  'Vence',
  'Situação',
  'Baixa',
  'Valor',
  'Pago',
  'Falta',
];

function linhaSimplificada(item: ItemDoRelatorio) {
  return [
    item.descricao,
    item.contraparte ?? 'Cartão',
    ROTULO_DA_ORIGEM[item.origem],
    formatarData(item.vencimento),
    formatarValor(item.restante),
  ];
}

function linhaAnalitica(item: ItemDoRelatorio) {
  return [
    item.observacao ? `${item.descricao}\n${item.observacao}` : item.descricao,
    item.contraparte ?? 'Cartão',
    item.categoria ?? '—',
    ROTULO_DA_FORMA_DE_PAGAMENTO[item.formaDePagamento],
    ROTULO_DA_ORIGEM[item.origem],
    formatarData(item.vencimento),
    ROTULO_DA_SITUACAO[item.status],
    item.dataDaBaixa ? formatarData(item.dataDaBaixa) : '—',
    formatarValor(item.valor),
    formatarValor(item.valorLiquidado),
    formatarValor(item.restante),
  ];
}
