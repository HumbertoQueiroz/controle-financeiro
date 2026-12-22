# Importação de fatura em CSV e OFX

`POST /cartoes/:id/importacoes` — `multipart/form-data` com o arquivo e o campo
`mesDeReferencia` (`AAAA-MM`).

## A regra que sustenta tudo

O README permite importar **a mesma fatura várias vezes no mesmo mês**, para atualização
incremental, e proíbe duplicar lançamentos idênticos.

A garantia está no **banco**, não no código: único em `(invoiceId, dedupeHash)` combinado
com `createMany({ skipDuplicates: true })` dentro de uma transação. Consultar antes de
inserir teria corrida — duas importações simultâneas do mesmo arquivo passariam as duas
pela verificação e gravariam tudo em dobro.

## A chave de deduplicação

`SHA-256` de:

```
cartaoId | mesDeReferencia | data (ISO) | descrição normalizada | valor | parcela | ocorrência
```

**Descrição normalizada** = trim + colapso de espaços + maiúsculas. O mesmo lançamento sai
como `MERCADO  SAO JOAO` numa exportação e `Mercado Sao Joao` na seguinte; sem normalizar,
a reimportação criaria uma cópia de cada linha.

**Ocorrência** é o índice da linha entre as linhas idênticas _dentro do arquivo_ (0, 1,
2…). É o componente que evita o erro caro: dois cafés de R$ 12,00 no mesmo dia são duas
despesas reais e produziriam a mesma chave sem ele. A segunda seria descartada como
duplicata, o usuário perderia uma despesa e só descobriria ao conferir o total.

Como a ocorrência vem da ordem no arquivo, o mesmo extrato reimportado gera a mesma
sequência — e linhas novas acrescentadas ao final não deslocam as antigas. É isso que faz a
importação incremental funcionar.

## Layouts

Estratégia por layout em `apps/api/src/lib/csv/layouts.ts`. Cada banco exporta colunas
diferentes; a interface `LayoutDeCsv` (`detectar` + `converter`) permite acrescentar um
banco novo sem tocar no serviço de importação, que é onde mora a regra de idempotência.

| Layout                | Reconhecido por                                                                |
| --------------------- | ------------------------------------------------------------------------------ |
| `nubank`              | `date`, `title`, `amount`                                                      |
| `brasileiro-generico` | `data`/`dt` + `descricao`/`lancamento`/`historico`/`estabelecimento` + `valor` |

O genérico fica por último na lista, para não sequestrar um arquivo que um layout
específico leria melhor.

**Delimitador** é detectado pela linha de cabeçalho. Passar a lista inteira ao `csv-parse`
não funciona: ele trata todos os candidatos como válidos ao mesmo tempo, e `R$ 1.120,50`
quebraria na vírgula decimal, chegando truncado em `1.120`. O cabeçalho é a linha segura
para contar, porque nele os candidatos só aparecem como separador.

**Valores** são convertidos para **string**, nunca `number`: `0.1 + 0.2` já erra na segunda
casa em ponto flutuante, e centavo perdido em fechamento de saldo é bug que ninguém
consegue explicar. A string vai direto para a coluna `Decimal(14,2)`.

**Datas** são construídas com `Date.UTC`. `new Date('2026-08-03')` é meia-noite UTC, que em
fuso negativo cai no dia 2 lido em horário local — o lançamento apareceria no dia anterior,
às vezes no mês anterior. `31/02` é recusado em vez de deixar o `Date` "corrigir" para 3 de
março sozinho.

## OFX

Leitor em `apps/api/src/lib/ofx/parser.ts`. O formato é escolhido **pelo conteúdo**, não pela
extensão (`lib/leitura-de-fatura.ts`): o arquivo começa com `OFXHEADER:` (OFX 1.x, SGML) ou
com `<?xml` seguido de `<OFX>` (OFX 2.x). Qualquer outra coisa vai para o leitor de CSV.

O leitor devolve as mesmas `LinhaDaFatura` do CSV, e daí para baixo o serviço não sabe de que
formato a linha veio. A consequência que importa: **a mesma compra gera o mesmo hash nos dois
formatos**. Importar o OFX e depois o CSV do mesmo mês não duplica nada — há teste para isso.

| Tag do OFX              | Vira                                                       |
| ----------------------- | ---------------------------------------------------------- |
| `DTPOSTED`              | data (só `AAAAMMDD`; hora e fuso são descartados)          |
| `TRNAMT`                | valor, **com o sinal invertido**                           |
| `MEMO`, `NAME`, `PAYEE` | descrição, nessa ordem de preferência                      |
| `TRNTYPE` = `PAYMENT`   | pagamento da fatura, além do reconhecimento pela descrição |

Decisões que vieram do arquivo real do Nubank:

- **O `FITID` é ignorado.** Seria a chave natural, mas o Nubank dá ao estorno o mesmo `FITID`
  da compra estornada. Deduplicar por ele descartaria o estorno e a fatura ficaria maior que
  a do banco. Também ficaria fora da chave que o CSV usa, quebrando a equivalência acima.
- **Sinal invertido.** No OFX a compra é negativa e o estorno e o pagamento são positivos — o
  contrário do CSV do mesmo banco. Invertido, a linha fica idêntica à do CSV.
- **Sem parser de XML.** O Nubank exporta `Lanchinhos & Cia` sem escapar o `&`, e um parser
  estrito recusaria a fatura inteira. As tags folha são lidas até o primeiro `<` ou quebra de
  linha, o que cobre o SGML que não fecha as tags e o XML que fecha. As entidades
  (`&amp;` etc.) são desfeitas; o `&` solto fica como veio.
- **Encoding.** O cabeçalho declara `CHARSET:1252`, mas o arquivo é UTF-8. O leitor tenta
  UTF-8 e só cai para Windows-1252 quando o UTF-8 é inválido.
- **Hora e fuso descartados.** Os bancos mandam a hora zerada (`20261208000000[-3:BRT]`), e
  aplicar o fuso só serviria para mudar a data de dia — e a mesma compra cairia em dias
  diferentes no OFX e no CSV.

Extrato de **conta corrente** (`BANKMSGSRSV1` sem `CREDITCARDMSGSRSV1`) é recusado: importado
num cartão, cada Pix e cada salário viraria gasto na fatura.

O `ACCTID` não é conferido contra o cartão escolhido. No Nubank ele é um UUID, sem relação com
os quatro últimos dígitos que o cadastro do cartão guarda.

## Pagamento da fatura

Uma linha é pagamento quando a **descrição** casa com `pagamento`, `pgto`, `pagto` ou
`débito automático`. Nunca pelo sinal do valor: estorno e cashback também vêm negativos, e
tratá-los como pagamento faria a fatura constar como paga sem ninguém ter pago.

O README manda registrar o pagamento **apenas se a fatura estiver em aberto**; caso
contrário, ignorar. O estado consultado é o de **antes** de qualquer escrita da importação
— depois da sincronização a fatura pode virar `PAID`, e a resposta seria outra.

Ignorar é silencioso para o usuário, mas não para o sistema: `ImportBatch.paymentsIgnored`
registra quantos foram descartados. Sem isso, "sumiu um pagamento" vira investigação sem
pista.

## Obrigações geradas

**Uma obrigação por fatura**, com o total e o vencimento dela, e não uma por lançamento.
Ninguém paga cada compra: paga a fatura. Uma por lançamento duplicaria a dívida (a fatura
já é o agregado), faria o relatório de contas a pagar listar dezenas de linhas que não
correspondem a pagamento nenhum, e obrigaria o estorno a cancelar obrigação individual em
vez de simplesmente reduzir o total.

**Mais uma obrigação por lançamento repassado** (`PATCH /lancamentos/:id/repasse`): o
terceiro passa a dever ao dono. As duas coexistem e **não se anulam** — o dono continua
devendo à fatura, e anular uma com a outra faria a fatura parecer menor do que é.

Desfazer o repasse **cancela** a obrigação em vez de apagá-la: se já houve pagamento
parcial, apagar sumiria com o registro de um dinheiro que trocou de mãos. Estorno não pode
ser repassado — seria uma cobrança invertida, com o terceiro a receber por uma compra que
não fez.

## Limitações conhecidas

- Um estabelecimento cujo nome contenha "pagamento" seria lido como quitação da fatura. O
  reconhecimento é por descrição, e não há campo de tipo nos CSVs de banco. No OFX há o
  `TRNTYPE`, mas o Nubank manda o pagamento como `CREDIT`, igual ao estorno — a descrição
  continua decidindo.
- O total da fatura pode ficar negativo quando há mais estorno que compra no mês. A
  obrigação nesse caso fica em zero — não se "deve menos que zero" —, e o crédito não é
  transportado automaticamente para o mês seguinte.
