-- O fornecedor por trás da descrição que o banco manda.
--
-- O apelido fica aqui, e não na linha da fatura, para valer retroativamente: renomear uma
-- vez arruma todas as compras daquele lugar, passadas e futuras. Na linha, cada importação
-- traria a mesma correção de novo.
--
-- A chave é a descrição normalizada, a mesma da deduplicação e da classificação em lote.
-- Um segundo critério faria "UBER  TRIP" e "Uber Trip" virarem dois fornecedores.
CREATE TABLE "Merchant" (
    "id" TEXT NOT NULL,
    "ownerId" TEXT NOT NULL,
    "descriptionKey" TEXT NOT NULL,
    "nickname" TEXT,
    "categoryId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Merchant_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "Merchant_ownerId_descriptionKey_key" ON "Merchant"("ownerId", "descriptionKey");
CREATE INDEX "Merchant_categoryId_idx" ON "Merchant"("categoryId");

ALTER TABLE "Merchant" ADD CONSTRAINT "Merchant_ownerId_fkey"
  FOREIGN KEY ("ownerId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "Merchant" ADD CONSTRAINT "Merchant_categoryId_fkey"
  FOREIGN KEY ("categoryId") REFERENCES "Category"("id") ON DELETE SET NULL ON UPDATE CASCADE;
