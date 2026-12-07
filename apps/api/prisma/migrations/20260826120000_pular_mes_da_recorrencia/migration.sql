-- Um mês em que a recorrência não deve gerar parcela.
--
-- Excluir a parcela do mês apagando a linha não funcionava: a geração é idempotente pelo
-- único (recorrência, mês), e apagar a linha apaga a marca que impede a recriação.
CREATE TABLE "RecurrenceSkip" (
    "id" TEXT NOT NULL,
    "recurrenceId" TEXT NOT NULL,
    "referenceMonth" CHAR(7) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "RecurrenceSkip_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "RecurrenceSkip_recurrenceId_referenceMonth_key"
    ON "RecurrenceSkip"("recurrenceId", "referenceMonth");

ALTER TABLE "RecurrenceSkip"
    ADD CONSTRAINT "RecurrenceSkip_recurrenceId_fkey"
    FOREIGN KEY ("recurrenceId") REFERENCES "Recurrence"("id") ON DELETE CASCADE ON UPDATE CASCADE;
