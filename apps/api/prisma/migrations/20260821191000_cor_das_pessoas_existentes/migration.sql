-- Dá cor às pessoas que já estavam cadastradas.
--
-- Migration própria, e não um UPDATE colado na que criou a coluna: aquela já rodou nos
-- bancos em uso, e editá-la faria o histórico de migrations divergir do que foi aplicado.
--
-- A cor sai da mesma paleta do código, girando pela ordem de cadastro **dentro de cada
-- agenda**. Uma ordem global faria a primeira pessoa de um usuário herdar a cor conforme a
-- quantidade de gente cadastrada por outros — o mesmo cadastro sairia com cores diferentes
-- dependendo de quem chegou antes no sistema.
WITH numeradas AS (
  SELECT
    "id",
    ROW_NUMBER() OVER (PARTITION BY "ownerId" ORDER BY "createdAt", "id") - 1 AS posicao
  FROM "Person"
  WHERE "color" IS NULL
)
UPDATE "Person" AS p
SET "color" = (ARRAY[
  '#ef4444', '#f97316', '#eab308', '#22c55e',
  '#14b8a6', '#3b82f6', '#8b5cf6', '#ec4899'
])[(numeradas.posicao % 8) + 1]
FROM numeradas
WHERE p."id" = numeradas."id";
