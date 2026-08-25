# Campos e painéis

As correções que valem para o app inteiro e por isso moram no componente, não na tela.

## O campo numérico

`type="number"` do navegador tem três defeitos que aparecem justo em tela de dinheiro. O
componente `Input` corrige os três quando o tipo é numérico, e nenhuma tela precisa saber
disso.

- **A roda do mouse alterava o valor.** Bastava o campo estar com foco e a pessoa rolar a
  página: o valor mudava sem ninguém digitar nada. É o pior dos três porque não deixa
  rastro — só aparece ao conferir o extrato. A correção é tirar o foco no `wheel`;
  `preventDefault` travaria a rolagem da página e o valor mudaria do mesmo jeito.
- **As setinhas** ocupavam a lateral e convidavam a um clique que ninguém quer numa tela em
  que o valor é digitado. Saíram por CSS (`appearance: textfield`).
- **`e`, `E` e `+` passavam**, porque o `number` aceita notação científica. "1e5" é valor
  válido para o navegador e lixo para quem preencheu.

**Campo de dinheiro corta na segunda casa decimal**, na digitação. Dinheiro tem duas casas;
a terceira seria arredondada pelo backend e a tela mostraria um número que não é o que foi
gravado. O corte reescreve o valor no próprio elemento, e não em estado, porque os
formulários daqui são não-controlados — um `useState` quebraria o `form.reset()`.

O que identifica um campo de dinheiro é `step="0.01"`, que já era a convenção do projeto.

## O painel

**Folga lateral para o contorno de foco.** `overflow-y-auto` recorta nos dois eixos, e o
`:focus-visible` desenha 2px de contorno com 2px de deslocamento **fora** da borda do campo
— que, num campo de largura cheia, cai exatamente na aresta do recorte. O sintoma era o
contorno aparecer em cima e embaixo e sumir dos lados. `-mx-1 px-1` na área de rolagem dá os
4px que faltavam.

**Folga no fim.** Colado na aresta inferior, o botão de salvar parecia cortado e virava alvo
de toque na borda da tela. `pb-6` na área de rolagem resolve para todos os painéis de uma
vez.

**Voltar no celular, fechar no desktop.** A mesma ação — `aoFechar` — com o gesto que cada
tamanho espera. No celular o painel sobe de baixo e ocupa a tela: ele se lê como tela nova, e
sair dela é "voltar". O X fica longe do polegar e diz "descartar" onde a pessoa só quer
recuar. A partir de `sm:`, onde o painel é um diálogo sobre a tela que continua visível
atrás, o X volta a ser o certo.

## Toda exclusão passa pelo `PainelDeConfirmacao`

Um componente só, em `components/ui/painel-de-confirmacao.tsx`, para não existirem oito
versões da mesma pergunta espalhadas pelas telas. Ele traz o par Cancelar / botão destrutivo,
o estado de "em andamento" e o lugar do erro.

**A descrição diz o efeito, não repete o título.** "Tem certeza?" não informa nada; o que a
pessoa precisa saber é o que some, o que fica e se dá para desfazer. Num app de dinheiro é
essa diferença que decide o clique — e cada tela sabe coisas que as outras não sabem: excluir
uma pessoa **anonimiza** quando ela já participa de alguma obrigação, encerrar uma recorrência
apaga só as parcelas futuras sem baixa, estornar uma baixa apaga **todos** os pagamentos do
título. Isso precisa estar escrito no lugar de cada uma.

O erro aparece **dentro** do painel. Quem acabou de confirmar está olhando para lá, e um aviso
numa faixa ao fundo passaria despercebido enquanto o painel some sozinho como se tivesse dado
certo.

Cancelar vem antes no DOM: o rodapé empilha em `flex-col-reverse` no celular, e é o botão
destrutivo que precisa ficar longe do polegar.

Arquivar categoria fica **de fora**: é reversível, a própria tela oferece o desarquivar, e
confirmação em ação que se desfaz num toque só ensina a clicar em "sim" sem ler.

## O voltar mora no `TituloDaSecao`

A prop `voltar={{ para, rotulo }}` desenha o link acima do título, com folga menor que a da
página — o link nomeia a origem e o título nomeia a tela, e separados eles deixam de se ler
como uma coisa.

**O destino é uma rota, nunca `history.back()`.** Quem chega por link direto de um aviso, ou
recarrega a página, não tem para onde o histórico voltar dentro do app — o botão levaria para
fora, ou para nada.

Toda tela que só se alcança a partir de outra tem o voltar: as de detalhe apontam para a
origem (a fatura para o cartão, o rolê para os grupos) e as do menu apontam para **Mais**, que
é de onde elas são abertas no celular. As cinco da barra inferior não têm — elas são a raiz.

## Colar valor no campo de dinheiro

A higienização vive no **`paste`**, não no `change`. Com `type="number"`, o navegador já fez o
próprio parse antes de qualquer código nosso ver o campo, e o que chega no `change` é o
estrago pronto.

O estrago era caro: em pt-BR, `R$ 1.909,26` colado virava **1,90**. O navegador lê o ponto de
milhar como separador decimal e para na vírgula — o valor entra errado por duas ordens de
grandeza, e nada na tela denuncia a perda.

`paraValorCanonico` aceita `R$ 1.909,26`, `1.909,26`, `1909,26`, `1909.26` e `1 909,26`, porque
quem cola pegou de um extrato, de uma mensagem ou de outra tela — nenhuma delas escreve no
formato do `input[type=number]`.

**A ambiguidade do ponto** é o miolo: `1.909` são mil novecentos e nove, e `1909.26` são mil
novecentos e nove e vinte e seis centavos, com o mesmo caractere em papéis opostos. A regra
que desempata: havendo vírgula, ela é o decimal e todo ponto é milhar; não havendo, um último
grupo de exatamente três dígitos é milhar, e qualquer outro tamanho é decimal.

Texto colado sem número nenhum devolve `null` e cai no comportamento nativo — limpar o campo
de quem colou por engano seria pior que não fazer nada.

## Editar traz o título preenchido

O painel de edição abre com **todos** os campos do título, contraparte inclusive. Abrir vazio
não é só desconforto: salvar sem tocar no campo apagaria o vínculo que existia.

Isso exigiu `contraparteId` no `lancamentoSchema` — o nome sozinho não diz qual ficha é, e o
seletor precisa do id. Foi o mesmo campo que fez a home separar "a receber por participante"
de um salário da "Empresa X", que tem contraparte escrita e pessoa nenhuma.

E exigiu o serviço **tratar** `pessoaId` no `atualizar`, que o ignorava em silêncio: a tela
oferecia trocar a pessoa e nada acontecia. Trocar a contraparte é escrever no lado oposto ao
do usuário — `debtorId` num a receber, `creditorId` num a pagar —, e escrever no lado errado
transformaria a conta em dívida de outra pessoa comigo.

## Switch ou par de botões

**Par de botões** quando as duas opções se **nomeiam** e nenhuma é o normal: "A receber" e
"A pagar". Ler o nome do outro lado é o que explica a diferença, e um switch obrigaria a
alternar para descobrir o que o outro estado faz.

**Switch** quando existe um padrão e um desvio dele: "Só meus gastos" ligado é o recorte
honesto, e desligá-lo é a exceção que alguém pede de vez em quando. O rótulo descreve o que
ligar faz.

O `Switch` é um `button` com `role="switch"`, e não um `input[type=checkbox]`: o alvo tem de
ser a linha inteira, e a caixinha nativa de 16px é alvo ruim no celular. A versão estilizada
dela precisaria de um `peer` só para pintar o trilho; o `role` diz a mesma coisa ao leitor de
tela com metade do CSS.

O auxílio muda com o estado, descrevendo o recorte **atual** em vez dos dois. Um texto que
explica os dois modos ao mesmo tempo obriga a ler os dois para saber em qual se está.

## A linha inteira é o alvo, e a borda também

Em lista selecionável — quem divide o rateio, por exemplo — o `button` recebe o `padding` e
ocupa a linha toda, com o valor **dentro** dele.

Foi um bug: o botão vivia no `flex-1` do nome e o valor ficava fora, então a metade direita da
linha, justamente onde o dedo cai ao ler o número, não respondia ao toque. Quem tocava perto
da borda não selecionava nada e concluía que a linha não era clicável.

Quando há campo de digitação na linha, a estrutura muda: aí a linha é uma moldura com dois
filhos, e o botão volta ao `flex-1` — o campo precisa receber o próprio clique.

**Nada de link esticado com `position: absolute`** por cima da linha. Contraria a diretriz de
layout do projeto e engole o clique no campo de valor do outro modo.

## As cores da navegação

Azul no que entra, laranja no que sai — e a seta apontando para o **movimento do dinheiro em
relação a você**: entra, seta para baixo; sai, seta para cima, como em extrato bancário.

Separado de positivo/negativo de propósito. Verde e vermelho dizem "bom" e "ruim", e uma
conta a pagar não é má notícia — é uma das duas metades do orçamento. Aqui a cor só diz de
que lado a tela está, vem sempre com o rótulo escrito ao lado, e some na impressão.

## O estado da tela na URL

`useParametroDaUrl` (`apps/web/src/lib/url.ts`) guarda mês, situação, filtro, direção e modo
na querystring, em vez de `useState`.

Isto existe para o link poder apontar para **um recorte**, e não só para uma página. Sem
isso, um "ver todos" levaria à tela certa mostrando outro mês e outro filtro — pior que não
ter link, porque o número visto não seria o número prometido. De quebra, o botão voltar do
navegador passa a funcionar e a tela sobrevive a um recarregamento.

Duas regras:

- **O valor padrão some da URL.** Uma URL que carrega o estado inicial inteiro é ilegível, e
  qualquer link compartilhado vira uma parede de parâmetros.
- **A troca usa `replace`.** Mudar de mês é ajuste da mesma tela, não navegação: empilhando
  no histórico, sair da página depois de olhar seis meses exigiria seis toques no voltar.

O valor lido da URL é texto e pode ser qualquer coisa. Cada tela normaliza o que aceita e cai
no padrão quando não reconhece, em vez de quebrar para quem colou um link editado à mão.

## O filtro de origem em a pagar

A lista aceita `?filtro=faturas|caixa|rateio|cartao|recorrentes`, traduzido na tela para os
parâmetros da API (`origem` e `formaDePagamento`).

O nome na URL é de produto, não de coluna: mudar o que "dinheiro e vale" abrange no futuro
não quebra nenhum link já compartilhado. E o filtro vive numa linha própria, separado de
"em aberto / baixadas / todas" — misturados, escolher "Faturas" pareceria desmarcar "Em
aberto".

## O mês que a tela abre

Duas funções, e a diferença é de propósito:

- `mesAtual()` — o mês do calendário. Telas de **consulta** usam esta: a pagar, categorias,
  participantes, orçamento. Quem procura o que vence em agosto não quer setembro.
- `mesDeTrabalho()` — o corrente até o dia **5**, o seguinte a partir do dia 6. O dashboard e
  o mês da fatura na importação usam esta.

A diferença está na pergunta que a tela responde. O dashboard e a importação respondem "em
que mês estou mexendo": passado o dia 5, a fatura do mês corrente já venceu, o salário já
entrou, e quem baixa o CSV agora está importando a fatura do mês seguinte.

Sem isso, todo dia 6 em diante começava com dois toques na seta de avançar antes de qualquer
coisa — e quem esquecesse importaria a fatura para o mês errado, que é o erro caro de
desfazer.

O dia da virada é a constante `DIA_DA_VIRADA`, e o dia 5 conta como mês corrente: "depois do
dia 5" começa no dia 6.

## As cores de categoria e de pessoa

Uma paleta só para as duas coisas (`PALETA_DE_CORES`, em `packages/shared/src/cores.ts`), e
não uma por domínio: as duas cores aparecem na **mesma linha** da fatura — o ponto da
categoria e o ponto de quem paga —, e duas paletas diferentes se pareceriam o suficiente para
confundir qual ponto é qual.

São oito. Mais que isso e os tons vizinhos deixam de ser reconhecíveis de relance, que é a
única coisa que a cor faz aqui.

**A cor da pessoa é atribuída, não perguntada.** Girando a paleta pela ordem de cadastro:
sortear faria duas pessoas cadastradas em seguida saírem com a mesma cor, e a cor existe
justamente para distingui-las. Pedir a cor no cadastro seria uma pergunta a mais só para
registrar alguém, e uma pessoa sem cor obrigaria toda tela a ter um caminho para o caso "sem
cor". O campo existe no formulário, opcional, para quem quiser escolher.

O backfill das pessoas que já existiam veio em **migration própria**, e não num `UPDATE`
colado na que criou a coluna: aquela já havia rodado nos bancos em uso, e editá-la faria o
histórico divergir do que foi aplicado. A ordem é por agenda — global, a primeira pessoa de
um usuário herdaria a cor conforme quantos outros já haviam cadastrado gente.

### A paleta e a cor livre

`SeletorDeCor` (`apps/web/src/components/ui/seletor-de-cor.tsx`) serve categoria e pessoa.

A paleta existe porque escolher entre 24 cores prontas é mais rápido que abrir um seletor e
mirar num gradiente — e porque as 24 já foram escolhidas para se distinguirem entre si, o que
uma cor livre não garante. O seletor livre existe porque nenhuma paleta cobre o azul exato do
time de alguém.

O valor escolhido vive num `input` escondido, e não num `radio` por cor. Com radios, a cor
livre precisaria de um radio cujo `value` muda enquanto a pessoa arrasta o seletor — e o
navegador desmarca um radio quando o `value` dele troca, fazendo a escolha se perder no meio
do arrasto. Um campo escondido guarda a escolha venha ela de onde vier.

Mexer no seletor **já escolhe** a cor. Exigir mexer e depois clicar no círculo faria a pessoa
sair achando que escolheu quando não escolheu.

### O ponto fica fora do `select`

`option` nativo só renderiza texto: não há como pintar uma bolinha dentro dele. Por isso
`PontoDeCor` fica **ao lado** do seletor, mostrando a cor do que está escolhido — que é a
pergunta que a cor responde quando se varre uma fatura de trinta linhas.

`PontoDeCor` é componente porque a mesma marca aparece em seis telas, e uma cópia por tela
divergiria no tamanho — o que faz duas marcas parecerem coisas diferentes. Sem cor definida
ele fica cinza em vez de desaparecer: um ponto que às vezes existe desalinha o texto ao lado.

### A cor é o mesmo mecanismo em pessoa, categoria e cartão

Os três giram a **mesma** paleta de 24 pela ordem de cadastro, dentro do escopo do dono. Uma
paleta por entidade faria o verde de uma pessoa e o verde de um cartão serem tons diferentes
do mesmo verde, que é pior que repetir a cor.

O cartão entrou por último e pelo mesmo motivo dos outros dois: na home, o bloco de a pagar
do cartão e a lista de faturas são lugares onde reconhecer qual cartão é qual exigia ler o
nome inteiro.

Girar em vez de sortear, aqui também: dois cartões cadastrados em seguida saindo com a mesma
cor derrotaria o propósito da cor.

### A opção vazia é o apelido do dono, não "Meu"

O `SeletorDePessoa` mostra na opção vazia o nome da ficha espelho do usuário logado, com a cor
dela — "Eu" de fábrica, trocável em Pessoas. O texto fixo servia a um dono só; num cartão
compartilhado, dois donos conferindo a mesma fatura precisam ver cada um o seu apelido.

`rotuloVazio` continua existindo para quando a opção vazia **não** é o dono ("Ninguém", num
lançamento à mão) — e aí ela não recebe cor, porque não é a ficha de ninguém.
