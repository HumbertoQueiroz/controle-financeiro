import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import type { ItemDoRelatorio, Relatorio } from '@controle/shared';
import { formatarValor } from '@controle/shared';
import { formatarData } from '@/lib/utils';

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
export function gerarPdfDoRelatorio(relatorio: Relatorio, filtros: string[]) {
  const pdf = new jsPDF({ unit: 'pt', format: 'a4' });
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

  if (relatorio.saldo !== null) {
    pdf.setFont('helvetica', 'bold').setFontSize(12);
    pdf.text(`Saldo final: ${formatarValor(relatorio.saldo)}`, margem, y);
    y += 20;
  }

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
      head: [['Descrição', 'Com quem', 'Origem', 'Vence', 'Valor']],
      body: bloco.itens.length
        ? bloco.itens.map((item) => [
            item.descricao,
            item.contraparte ?? 'Cartão',
            ROTULO_DA_ORIGEM[item.origem],
            formatarData(item.vencimento),
            formatarValor(item.restante),
          ])
        : [[{ content: 'Nada neste filtro', colSpan: 5 }]],
      styles: { fontSize: 9, cellPadding: 4 },
      headStyles: { fillColor: [79, 70, 229] },
      columnStyles: { 4: { halign: 'right' } },
    });

    y = (pdf as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable.finalY + 24;
  }

  pdf.save(`relatorio-peculium-${new Date().toISOString().slice(0, 10)}.pdf`);
}
