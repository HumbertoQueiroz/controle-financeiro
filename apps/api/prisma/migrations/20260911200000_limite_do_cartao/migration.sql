-- O limite total do cartão, para a tela poder responder "quanto ainda posso gastar".
--
-- Nulo é o padrão: cadastrar um cartão não pode exigir abrir o app do banco para conferir um
-- número que não muda o funcionamento de nada.
ALTER TABLE "CreditCard" ADD COLUMN "creditLimit" DECIMAL(14,2);
