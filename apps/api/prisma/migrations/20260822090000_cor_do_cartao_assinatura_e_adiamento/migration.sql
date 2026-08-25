-- Cor do cartão, assinatura recorrente cobrada no cartão, e o registro de adiamento.

-- 1. Cor do cartão, para reconhecê-lo de relance na home. Mesma paleta das pessoas.
ALTER TABLE "CreditCard" ADD COLUMN "color" TEXT;

-- Os cartões que já existem giram a paleta pela ordem de cadastro dentro de cada dono. Uma
-- ordem global faria o primeiro cartão de alguém herdar a cor conforme quantos cartões
-- outros usuários cadastraram antes.
WITH numerados AS (
  SELECT
    "id",
    ROW_NUMBER() OVER (PARTITION BY "ownerUserId" ORDER BY "createdAt", "id") - 1 AS posicao
  FROM "CreditCard"
  WHERE "color" IS NULL
)
UPDATE "CreditCard" AS c
SET "color" = (ARRAY[
  '#ef4444', '#f97316', '#f59e0b', '#eab308', '#84cc16', '#22c55e',
  '#10b981', '#14b8a6', '#06b6d4', '#0ea5e9', '#3b82f6', '#6366f1',
  '#8b5cf6', '#a855f7', '#d946ef', '#ec4899', '#f43f5e', '#78716c',
  '#b91c1c', '#c2410c', '#a16207', '#15803d', '#0f766e', '#1d4ed8'
])[(numerados.posicao % 24) + 1]
FROM numerados
WHERE c."id" = numerados."id";

-- 2. Assinatura recorrente cobrada no cartão.
--
-- Com cartão, a parcela do mês nasce como linha projetada da fatura em vez de obrigação
-- avulsa: a assinatura entra no previsto do mês que vem sem esperar o extrato, e a linha
-- real substitui a projeção quando ele chega.
ALTER TABLE "Recurrence" ADD COLUMN "cardId" TEXT;

ALTER TABLE "Recurrence"
  ADD CONSTRAINT "Recurrence_cardId_fkey"
  FOREIGN KEY ("cardId") REFERENCES "CreditCard"("id") ON DELETE SET NULL ON UPDATE CASCADE;

CREATE INDEX "Recurrence_cardId_idx" ON "Recurrence"("cardId");

-- O vínculo da linha projetada com a assinatura que a gerou. É por ele que o extrato
-- reconhece a projeção em vez de duplicá-la: a data e o centavo do extrato só se conhecem
-- quando ele chega, então o dedupeHash não casa as duas.
ALTER TABLE "InvoiceEntry" ADD COLUMN "recurrenceId" TEXT;

ALTER TABLE "InvoiceEntry"
  ADD CONSTRAINT "InvoiceEntry_recurrenceId_fkey"
  FOREIGN KEY ("recurrenceId") REFERENCES "Recurrence"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Uma projeção por assinatura por fatura: a segunda seria a mesma assinatura contada duas
-- vezes no orçamento do mês. NULL não conflita no Postgres, então as linhas de extrato
-- comuns — que não têm assinatura — seguem livres.
CREATE UNIQUE INDEX "InvoiceEntry_invoiceId_recurrenceId_key"
  ON "InvoiceEntry"("invoiceId", "recurrenceId");

-- 3. Adiamento de título.
--
-- Adiar move o `dueDate`: é o mesmo título, e o combinado mudou a data, não criou dívida
-- nova. Estas colunas guardam de onde ele veio, porque mover a data sem registrar nada
-- apaga a informação de que aquilo era de outro mês.
ALTER TABLE "Obligation" ADD COLUMN "postponedFrom" CHAR(7);
ALTER TABLE "Obligation" ADD COLUMN "postponedCount" INTEGER NOT NULL DEFAULT 0;
