-- Observação no lançamento financeiro e na linha da fatura.
--
-- Separada da descrição de propósito: a descrição é o nome do lançamento e aparece em
-- lista, busca e relatório. Enfiar o contexto nela faria a coluna crescer e a busca casar
-- com o texto errado. Na fatura há um motivo a mais — a descrição vem do banco e mudá-la
-- quebraria a deduplicação da reimportação.
ALTER TABLE "Obligation" ADD COLUMN "note" TEXT;
ALTER TABLE "InvoiceEntry" ADD COLUMN "note" TEXT;
