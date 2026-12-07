-- O valor da parcela passa a compor a identidade do parcelamento: duas compras da mesma
-- loja, com o mesmo total de parcelas e o mesmo mês de início, são planos diferentes.
DROP INDEX "Installment_cardId_descriptionKey_installments_firstMonth_key";

CREATE UNIQUE INDEX "Installment_cardId_descriptionKey_installments_firstMonth_amount_key"
  ON "Installment"("cardId", "descriptionKey", "installments", "firstMonth", "amount");
