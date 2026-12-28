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
| **Progresso**             | "3 de 10 parcelas de R$ 89,90"                               |
| **Total do parcelamento** | À direita                                                    |
| **Pago** e **falta**      | Abaixo do total, menores; os dois somam o total              |
| **Parcelas**              | Uma etiqueta por parcela, com o mês da fatura e o valor dela |

As parcelas cobradas antes de o cartão entrar no sistema contam como pagas: uma compra que
apareceu pela primeira vez na 3ª de 3 parcelas já está quitada, e não "1 de 3".

A etiqueta do cartão existe porque, olhando um lançamento solto na fatura, não dá para
saber de onde ele veio quando você tem mais de um cartão.

## As etiquetas das parcelas

| Aparência              | Significado                                         |
| ---------------------- | --------------------------------------------------- |
| **Preenchida**         | A parcela já veio num extrato de verdade            |
| **Contorno tracejado** | A parcela é projeção: ainda não apareceu no extrato |

Só as preenchidas contam como pagas. Se as projetadas contassem, o "quanto falta" pareceria
menor do que é — o sistema estaria dando por concluído um pagamento que ainda não aconteceu.

## Compras parceladas no cartão de outra pessoa da casa

Se você fez uma compra parcelada no cartão de outra pessoa da casa e ela repassou a compra
para você, o parcelamento aparece aqui também, com o cartão identificado pelo titular —
"Nubank de Humberto". Os valores são os **da sua parte**: a parcela, o total e o que falta.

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
