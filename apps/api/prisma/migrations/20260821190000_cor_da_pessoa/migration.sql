-- Cor da pessoa, para reconhecê-la de relance numa fatura de trinta linhas.
--
-- Atribuída na criação a partir de uma paleta fixa, e não escolhida: pedir a cor no cadastro
-- é uma pergunta a mais para cadastrar alguém, e uma pessoa sem cor obrigaria toda tela a
-- ter um caminho para o caso "sem cor".
ALTER TABLE "Person" ADD COLUMN "color" TEXT;
