-- Rateio de uma compra da fatura entre várias pessoas.
--
-- Substitui o "repassado a uma pessoa", que só sabia dizer "esta compra é toda do Bruno".
-- Ratear entre três é o mesmo problema com N em vez de 1, e manter os dois mecanismos faria
-- a correção de um esquecer o outro.
--
-- A sua parte não é cota: as cotas somam no máximo o valor da compra, e o que sobra é seu —
-- a mesma regra do rateio de grupo, onde a cota de quem pagou não vira obrigação.
CREATE TABLE "EntryShare" (
    "id" TEXT NOT NULL,
    "entryId" TEXT NOT NULL,
    "personId" TEXT NOT NULL,
    "amount" DECIMAL(14,2) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "EntryShare_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "EntryShare_entryId_personId_key" ON "EntryShare"("entryId", "personId");
CREATE INDEX "EntryShare_personId_idx" ON "EntryShare"("personId");

ALTER TABLE "EntryShare" ADD CONSTRAINT "EntryShare_entryId_fkey"
  FOREIGN KEY ("entryId") REFERENCES "InvoiceEntry"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "EntryShare" ADD CONSTRAINT "EntryShare_personId_fkey"
  FOREIGN KEY ("personId") REFERENCES "Person"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Os repasses que já existem viram cotas do valor cheio: "toda do Bruno" é uma cota só.
INSERT INTO "EntryShare" ("id", "entryId", "personId", "amount", "createdAt", "updatedAt")
SELECT gen_random_uuid(), "id", "forwardedToPersonId", "amount", "createdAt", CURRENT_TIMESTAMP
FROM "InvoiceEntry"
WHERE "forwardedToPersonId" IS NOT NULL;

-- E as obrigações desses repasses passam a apontar para a **cota**, não para o lançamento:
-- com N cotas por compra, apontar para o lançamento tornaria impossível saber qual
-- obrigação é de qual pessoa.
UPDATE "Obligation" AS o
SET "originId" = c."id"
FROM "EntryShare" AS c
WHERE o."originType" = 'CARD_ENTRY' AND o."originId" = c."entryId";

ALTER TABLE "InvoiceEntry" DROP CONSTRAINT IF EXISTS "InvoiceEntry_forwardedToPersonId_fkey";
DROP INDEX IF EXISTS "InvoiceEntry_forwardedToPersonId_idx";
ALTER TABLE "InvoiceEntry" DROP COLUMN "forwardedToPersonId";
