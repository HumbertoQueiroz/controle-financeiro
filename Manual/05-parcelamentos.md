# 5. Parcelamentos

Em **Mais → Parcelamentos** (ou na barra lateral, no computador).

Esta tela responde o que não cabe na fatura: **quanto ainda falta de cada compra parcelada
e em que meses ela vai continuar aparecendo**. Olhando fatura a fatura, você teria de abrir
doze meses e somar à mão.

## Como um parcelamento nasce

Sozinho, ao importar a fatura. Quando o extrato traz uma compra parcelada — "Farmácia 3/10",
"Notebook 1/12" —, o sistema cria o parcelamento e lança **todas as parcelas restantes** nas
faturas futuras.

Nos meses seguintes, quando aquela parcela aparecer no extrato, ela é reconhecida e
ignorada, porque já existe.

## O que cada cartão mostra

| Informação                | Onde aparece                                                 |
| ------------------------- | ------------------------------------------------------------ |
| **Descrição**             | No topo                                                      |
| **Cartão**                | Etiqueta com o nome do cartão em que a compra foi passada    |
| **Progresso**             | "Parcela 3 de 10 · R$ 89,90 cada · 2 pagas"                  |
| **Total do parcelamento** | À direita                                                    |
| **Pago** e **falta**      | Abaixo do total, menores; os dois somam o total              |
| **Parcelas**              | Uma etiqueta por parcela, com o mês da fatura e o valor dela |

A **parcela atual** é a última que o banco já cobrou, a que veio no extrato. **Paga** é outra
coisa: a parcela cuja fatura você já quitou. Por isso uma compra na 3ª de 3, com a fatura de
janeiro ainda por vencer, mostra "Parcela 3 de 3 · 2 pagas" e ainda falta uma parcela.

As parcelas cobradas antes de o cartão entrar no sistema contam como pagas: uma compra que
apareceu pela primeira vez na 3ª parcela já teve a 1ª e a 2ª pagas, fora do sistema.

A etiqueta do cartão existe porque, olhando um lançamento solto na fatura, não dá para
saber de onde ele veio quando você tem mais de um cartão.

## As etiquetas das parcelas

| Aparência              | Significado                                          |
| ---------------------- | ---------------------------------------------------- |
| **Verde, com ✓**       | A parcela está paga                                  |
| **Preenchida**         | A parcela já veio no extrato, mas ainda não foi paga |
| **Contorno tracejado** | A parcela é projeção: ainda não apareceu no extrato  |

Só as pagas contam no **pago**. A que veio no extrato e ainda não foi paga, e as projetadas,
entram no **falta**.

## Compras parceladas no cartão de outra pessoa da casa

Se você fez uma compra parcelada no cartão de outra pessoa da casa e ela repassou a compra
para você, o parcelamento aparece aqui também, com o cartão identificado pelo titular —
"Nubank de Humberto". Os valores são os **da sua parte**: a parcela, o total e o que falta. Para você, uma parcela
fica **paga** quando a sua parte dela recebe baixa nas suas contas a pagar, e não quando o
titular paga a fatura dele.

Esses parcelamentos são só para consulta. Trocar quem paga e remover parcelas futuras ficam
com o titular do cartão. No filtro, eles entram em **Meus**.

## Filtrar por quem paga

No topo da tela, o seletor **Quem paga** mostra só os parcelamentos de uma pessoa:

| Opção        | O que mostra                                                          |
| ------------ | --------------------------------------------------------------------- |
| **Todos**    | Tudo que está em curso — é como a tela abre                           |
| **Seu nome** | Só as compras que ficaram por sua conta                               |
| **Fulano**   | Só as compras que você repassou àquela pessoa, com a cor dela ao lado |

A lista de pessoas vem dos parcelamentos que estão na tela, não da sua agenda inteira: quem
não paga nenhuma compra parcelada não aparece, para o filtro não oferecer nomes que não
escondem nada. Se ninguém além de você paga parcelamento, o seletor nem é exibido.

O filtro escolhido fica na barra de endereço, então dá para guardar ou mandar o link já
recortado, e o botão voltar do navegador desfaz a escolha.

Quando o filtro esconde tudo, a tela avisa que **há parcelamentos, só não dessa pessoa**, e
oferece **Ver todos**.

## Trocar quem paga

Use **Quem paga** no rodapé do cartão. A troca vale para **todas as parcelas, inclusive as
futuras**.

É intencional: se a compra era do Bruno, todas as doze são dele. Corrigir uma a uma seria
trabalho repetido e abriria espaço para metade ficar num responsável e metade em outro.

Ao escolher alguém, cada parcela vira uma conta a receber daquela pessoa, nos respectivos
meses. Ao voltar para **Meu**, essas cobranças são canceladas.

## Remover parcelas futuras

O botão **Remover parcelas futuras** apaga o parcelamento e as parcelas **que ainda não
apareceram em extrato**.

As que já vieram do banco **ficam**: elas são fato consumado, e apagá-las mudaria o total de
faturas passadas que você já conferiu.

Use quando a compra foi cancelada, ou quando você quitou o parcelamento de uma vez e as
parcelas seguintes não vão mais chegar.

> Se todas as parcelas já vieram de extrato, não há o que remover, e o sistema avisa.
