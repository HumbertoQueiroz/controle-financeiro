---
agente: iniciante
rodada: 1
data: 2026-12-21
escopo: familia
ambiente: http://localhost:5173 + http://localhost:4000
campos_inventariados: 22
campos_com_t1: 20
campos_com_t2: 20
testes_extras: [T3, T4, T5, T6, T7, T8, T9]
achados_erro: 17
achados_decisao: 2
achados_sugestao: 2
---

# Relatório — usuário iniciante — rodada 1

## Resumo
A causa que mais atinge o usuário é única: toda recusa de validação do Zod chega à tela como "Dados inválidos", sem dizer qual campo nem o que fazer (INI-001), e em dois formulários o erro aparece longe do campo. Em segundo lugar, **nenhum nome tem limite superior** além do nome da casa: o "Seu nome" do convite aceita 5.007 caracteres e o toggle de visão de quem tem esse nome vai parar a 41.000 px da tela (INI-004); descrição e valor de uma solicitação também estouram a largura (INI-006, INI-007, INI-020). Duplo clique cria dois convites, duas casas e dois pedidos de alteração (INI-010, INI-011). Nome só com caractere invisível (U+200B) é aceito e gera casa, membro e mensagem "em branco" (INI-002). A autorização entre casas e papéis se comportou bem (colaborador não renomeia, não convida, não entra em casa alheia por `x-espaco`).

## Cobertura

| Tela | Campo | Arquivo | T1 | T2 | Extras |
|---|---|---|---|---|---|
| Família › Renomear | Nome da casa | `familia.tsx:538` | ✅ tela+API | ✅ tela+API | T3 T4 T5 T7 T8 T9 |
| Família › Minhas casas | Nova casa (nome) | `familia.tsx:494` | ✅ tela+API | ✅ tela+API | T3 T4 T7 T8 |
| Família › Convidar | E-mail da pessoa | `familia.tsx:367` | ✅ tela+API | ✅ tela+API | T3 T6 T7 T8 |
| Família › Convidar | Papel do convite | `familia.tsx:372` | ✅ API (valor fora da lista recusado) | ✅ API | T7 T8 |
| Família › Convidar | WhatsApp | `familia.tsx:386` | ✅ tela+API | ✅ tela+API | T6 T7 T8 |
| Família › Convidar | Vincular a pessoa da lista (`pessoaId`) | `familia.tsx:394` | ✅ API (uuid lixo 400, inexistente 404) | ✅ API | T7 |
| Família › Quem participa | Papel do membro (select) | `familia.tsx:162` | ✅ código (mesmo enum `papelNoEspacoSchema`) | ✅ código | T8 |
| Família › Visão | Interruptor "ver meus lançamentos" | `familia.tsx:264` | ✅ API (uuid lixo, inexistente, o próprio) | ✅ API | T4 T8 |
| Família › Minhas casas | Escolha de casa padrão ("Tornar padrão") | `familia.tsx:476` | ✅ API (casa alheia 403) | ✅ API | — |
| Topo/barra › Seletor de casa | Casa ativa (`x-espaco`) | `seletor-de-espaco.tsx:399` | ✅ API (lixo, alheia, vazio) | ✅ tela (nome invisível, emoji, HTML, RTL) | T8 |
| Convite público | Seu nome | `convite-familia.tsx:345` | ✅ tela+API | ✅ tela+API | T3 T5 T7 T8 |
| Convite público | Senha / Repita a senha | `convite-familia.tsx:348` | ✅ API (72 e 73 bytes, acentos, emoji, espaços) | ✅ API | T3 T7 T8 |
| Convite público | Aceites (Termos, Privacidade) | `convite-familia.tsx:350` | ✅ API (false recusado) | ✅ API | T8 |
| Solicitações › Aprovar/Recusar | Observação da decisão | `solicitacoes.tsx:46` | ✅ API (500, 501, espaços, U+0000) | ✅ API | T7 (a tela não tem o campo; só a API) |
| Painel › Pedir alteração | O que está errado | `painel-de-lancamento.tsx:228` | ✅ tela+API | ✅ tela+API | T3 T4 T5 T7 T8 T9 |
| Painel › Pedir alteração | Descrição | `painel-de-lancamento.tsx:260` | ✅ tela+API | ✅ tela+API | T4 T7 T8 T9 |
| Painel › Pedir alteração | Valor | `painel-de-lancamento.tsx:276` | ✅ API (30 dígitos, 2147483648, 0,001) | ✅ API | T6 T7 T8 |
| Painel › Pedir alteração | Vencimento | `painel-de-lancamento.tsx:432` | ✅ API | ✅ API | T6 |
| Painel › Pedir alteração | Forma de pagamento | `painel-de-lancamento.tsx:317` | ✅ API (`PIX` recusado) | ✅ API | T8 |
| Painel › Pedir alteração | Observação | `painel-de-lancamento.tsx:336` | ✅ API (5000 recusado) | ⛔ só T1 feito; T2 não rodado nesta rodada | T8 |
| Painel › Pedir alteração | Categoria | `painel-de-lancamento.tsx:246` | ⛔ não testado na tela (lista fechada; só `abc` recusado na API) | ✅ API | — |
| Painel › Pedir alteração | Para quem (pessoa) | `painel-de-lancamento.tsx:303` | ✅ API | ⛔ só código | — |

Contagem dos ✅: T1 = 20 de 22, T2 = 20 de 22 (Observação e Categoria/Pessoa ficaram parciais, motivos acima). Observação: o campo "Senha" e "Repita a senha" contam como uma linha, como o componente `ParDeSenhas`.

## Achados

### INI-001 · alta · erro · T7
- **Campo:** todos os formulários do escopo — causa em `apps/api/src/plugins/error-handler.ts:31-33`
- **Camadas:** a API devolve `{"codigo":"DADOS_INVALIDOS","mensagem":"Dados inválidos"}` sem a lista `campos`; o front (`apps/web/src/lib/api.ts:82-85`) só lê `mensagem`.
- **Passos:** 1. Família › Renomear, digitar dois espaços, Enter. 2. Convidar com WhatsApp de 10 dígitos. 3. Convite público com nome `   `. 4. Pedir alteração com mensagem `   `.
- **Esperado:** "O nome precisa de pelo menos 2 letras", "O WhatsApp precisa de 11 dígitos: DDD e o número" (a frase já existe em `pessoa.ts:33`), junto do campo.
- **Obtido:** sempre "Dados inválidos". Em Renomear aparece sob o campo; em Pedir alteração aparece no **fim do painel**, fora da tela no celular (`@y` do alerta fora da dobra); no convite público aparece **acima do título** (y=164, campo em y=363). A frase em português de cada schema (`espaco.ts:36` "Informe o nome", `espaco.ts:138` "Conte o que está errado") nunca chega ao usuário.
- **Evidência:** respostas da API nos testes de nome, WhatsApp 10 dígitos, mensagem; medição das posições dos alertas.
- **Correção sugerida:** no ramo `validation` do handler, montar `campos` a partir dos erros do Zod (como o ramo `ZodError` já faz) e fazer o front mostrar a mensagem do campo perto dele.
- **Assinatura:** `apps/api/src/plugins/error-handler.ts|todos-os-formularios|T7-mensagem`

### INI-002 · media · erro · T2
- **Campo:** Nome da casa e "O que está errado" — `packages/shared/src/schemas/espaco.ts:36` e `:138`
- **Camadas:** front só `required minLength=2`; API `z.string().trim().min(2)`; `trim()` não remove U+200B; banco `String`.
- **Passos:** `POST /espacos` e `PATCH /familia` com `nome: "\u200b\u200b\u200b"`; `POST /solicitacoes` com `mensagem: "\u200b\u200b\u200b\u200b"`.
- **Esperado:** recusa, como `"  "`.
- **Obtido:** 201/200. Casa sem nome visível: opção em branco no seletor de casa (do topo e da barra), linha em branco em "Minhas casas", título da página vazio. A solicitação mostra `“​​​​”` (aspas vazias) ao dono.
- **Evidência:** corpo da resposta `{"nome":"​​​"}`; texto da página com a linha em branco; `solicitacoes` listando a mensagem invisível.
- **Correção sugerida:** `.refine` que remova `\u200b-\u200d\ufeff` antes de contar, ou normalizar no schema compartilhado.
- **Assinatura:** `packages/shared/src/schemas/espaco.ts|nome-da-casa|T2-invisiveis`

### INI-003 · media · erro · T2
- **Campo:** Nome da casa, mensagem e alterações de uma solicitação, "Seu nome" do convite — `packages/shared/src/schemas/espaco.ts:36`, `:138`, `compartilhamento.ts:70`
- **Camadas:** nenhuma camada barra U+0000; o PostgreSQL recusa `0x00` em `text`.
- **Passos:** `POST /espacos {"nome":"qa-ini-\u0000x"}`; `POST /solicitacoes` com `mensagem` ou `alteracoes.descricao` com `\u0000`; `POST /convite-familia/:token/aceitar` com `nome` com `\u0000`.
- **Esperado:** 400 com mensagem.
- **Obtido:** 500 `{"codigo":"ERRO_INTERNO","mensagem":"Erro interno"}` nos quatro. Só pela API (o teclado não digita U+0000), mas a colagem de texto copiado de PDF pode trazer.
- **Evidência:** 4 respostas 500.
- **Correção sugerida:** `.refine((v) => !v.includes('\u0000'))` num `textoSeguroSchema` compartilhado.
- **Assinatura:** `packages/shared/src/schemas/espaco.ts|nome-da-casa|T2-nulo`

### INI-004 · alta · erro · T1
- **Campo:** Seu nome (convite público) — `apps/web/src/pages/convite-familia.tsx:345`
- **Camadas:** front sem `maxLength` · API `z.string().trim().min(2)` sem `.max` (`packages/shared/src/schemas/compartilhamento.ts:70`) · banco `String`.
- **Passos:** aceitar convite com nome de 5.007 caracteres sem espaço, depois o dono abre Família no celular (375 px).
- **Esperado:** limite (por exemplo 80) alinhado nas três camadas, com aviso.
- **Obtido:** aceito (200). Em Família › "Quem vê os meus lançamentos" o rótulo do interruptor não quebra nem trunca: o `scrollWidth` do documento vai a **41.049 px** e o interruptor desse membro fica a x=41.049 — o dono não consegue liberar nem tirar a visão dessa pessoa. A lista "Quem participa" trunca bem (`truncate`), o interruptor não.
- **Evidência:** medição `document.documentElement.scrollWidth = 41049`, `[role=switch]` com `right = 41049`; `membros` com `nome.length = 5007`.
- **Correção sugerida:** `.max(80)` + `maxLength={80}`; o rótulo do `Switch` (`components/ui/switch.tsx`) precisa de `min-w-0 break-words`.
- **Assinatura:** `packages/shared/src/schemas/compartilhamento.ts|seu-nome|T1-tamanho`

### INI-005 · media · erro · T1
- **Campo:** Nome da casa (exibido no título da página) — `apps/web/src/pages/familia.tsx:119`, componente `TituloDaSecao` em `apps/web/src/components/ui/cartao.tsx:20`
- **Camadas:** 60 caracteres é o limite nas três camadas (consistente), mas a exibição não quebra palavra longa.
- **Passos:** renomear a casa para `qa-ini-` + 53 `a` (60 caracteres), abrir Família em 375×812.
- **Esperado:** o título quebra ou trunca.
- **Obtido:** o `h1` mede 469 px num viewport de 375; o documento ganha scroll horizontal (485 px) e o título é cortado na borda; o painel "Link copiado" também aparece cortado à direita.
- **Evidência:** `INI-titulo-estoura.jpg`; `scrollWidth 485 > 375`.
- **Correção sugerida:** `break-words` (ou `truncate`) no título.
- **Assinatura:** `apps/web/src/components/ui/cartao.tsx|titulo-da-secao|T1-tamanho`

### INI-006 · media · erro · T1
- **Campo:** Solicitações — valor das alterações — `apps/web/src/pages/solicitacoes.tsx:160-168`
- **Camadas:** `String(valor)` num `<li>` sem quebra.
- **Passos:** pedir alteração de descrição com 300 caracteres sem espaço; abrir `/app/solicitacoes` no celular.
- **Esperado:** texto quebra dentro do cartão.
- **Obtido:** `scrollWidth` do cartão 32.403 px contra 343 de largura; a página inteira ganha scroll lateral de 32 mil px (o título do cartão está com `truncate`, só a linha "Descrição:" vaza).
- **Evidência:** medição `document.documentElement.scrollWidth = 32419`.
- **Correção sugerida:** `break-words` no `<li>` e no `<p>` da mensagem e da observação.
- **Assinatura:** `apps/web/src/pages/solicitacoes.tsx|valor-da-alteracao|T1-tamanho`

### INI-007 · media · erro · T1
- **Campo:** Painel › Pedir alteração — subtítulo com a descrição do lançamento — `apps/web/src/features/lancamentos/painel-de-lancamento.tsx:292` (prop `descricao` do `Painel`, `components/ui/painel.tsx`)
- **Camadas:** a descrição do lançamento é exibida como subtítulo sem quebra.
- **Passos:** abrir "Pedir alteração" num lançamento com descrição longa sem espaço (celular).
- **Esperado:** quebra ou truncamento.
- **Obtido:** o `<p>` do subtítulo mede 37.784 px contra 282; o cabeçalho do painel vaza à direita do título (medição abaixo).
- **Evidência:** medição `P scrollWidth 37784 > clientWidth 282` dentro de `[role=dialog]`.
- **Correção sugerida:** `truncate` ou `break-words` no subtítulo do `Painel`.
- **Assinatura:** `apps/web/src/components/ui/painel.tsx|subtitulo|T1-tamanho`

### INI-008 · media · decisao · T1
- **Campo:** Descrição (Pedir alteração / lançamento) — `packages/shared/src/schemas/lancamento.ts:19`, `painel-de-lancamento.tsx:260`
- **Camadas:** front sem `maxLength` · API `.trim().min(2)` sem `.max` · banco `String` (`schema.prisma:468`). Aceitou 5.000 caracteres e aprovou a alteração.
- **Pergunta de produto:** qual o limite da descrição de um lançamento (o contraparte já tem 80, a observação 500)? Sem ele, INI-006 e INI-007 voltam por qualquer valor.
- **Evidência:** solicitação aprovada com `descricao` de 5.007 caracteres (resposta 200).
- **Assinatura:** `packages/shared/src/schemas/lancamento.ts|descricao|T1-tamanho`

### INI-009 · media · erro · T2
- **Campo:** Solicitações — lista de campos alterados — `apps/web/src/pages/solicitacoes.tsx:167`
- **Camadas:** `String(valor)` direto do JSON.
- **Passos:** abrir Solicitações com pedidos de vencimento, valor e forma de pagamento.
- **Esperado:** "Vencimento: 03/03/2026", "Valor: R$ 150,50", "Forma de pagamento: Dinheiro".
- **Obtido:** `Vencimento: 2026-03-03T00:00:00.000Z`, `Valor: 150.5`, `Valor: 999999999999999999999999999999`. Forma de pagamento mostraria o código do enum (leitura do código, a confirmar na tela).
- **Evidência:** texto da página de Solicitações.
- **Correção sugerida:** formatar por tipo de campo (`formatarData`, `Valor`, rótulo da forma).
- **Assinatura:** `apps/web/src/pages/solicitacoes.tsx|campos-alterados|T2-formato`

### INI-010 · alta · erro · T4
- **Campo:** Gerar convite e Criar casa — `apps/web/src/pages/familia.tsx:333-359` e `:433-441`
- **Camadas:** o botão só desabilita depois do re-render; dois cliques seguidos disparam dois `mutate`.
- **Passos:** preencher e-mail, duplo clique em "Gerar convite"; digitar nome, duplo clique em "Criar casa"; duplo clique em "Salvar" no Renomear.
- **Esperado:** um registro.
- **Obtido:** 2 `POST /familia/convites` (2 convites pendentes para `qa-ini-clique2@exemplo.test`, só o link do último aparece, o primeiro continua válido por 7 dias); 2 casas `qa-ini-clique duplo casa`; 2 `PATCH /familia` (esse inofensivo).
- **Evidência:** `read_network_requests` com duas requisições seguidas; `GET /familia` com 2 convites; `GET /espacos` com 2 casas.
- **Correção sugerida:** travar com `convidar.isPending` já no início do `aoEnviar`, ou desabilitar pelo estado local; no back, índice único parcial `(spaceId, email)` para convite pendente.
- **Assinatura:** `apps/web/src/pages/familia.tsx|gerar-convite|T4-clique-duplo`

### INI-011 · media · erro · T4
- **Campo:** Pedir alteração (botão Enviar) — `apps/api/src/modules/spaces/solicitacoes.service.ts:114-123`
- **Camadas:** `findFirst` de pendente seguido de `create`, sem transação nem índice único.
- **Passos:** abrir "Pedir alteração", preencher, duplo clique em salvar.
- **Esperado:** 1 criada e 1 resposta 409 ("já tem um pedido aberto") — que é o que a API faz em chamadas sequenciais.
- **Obtido:** dois `POST /solicitacoes` → 201 e 201; o dono vê dois pedidos pendentes idênticos.
- **Evidência:** `GET /solicitacoes?pendentes=true` com duas linhas `qa-ini-clique duplo`.
- **Correção sugerida:** índice único parcial `(obligationId, requestedById) WHERE status='PENDING'` e tratar o P2002 como 409.
- **Assinatura:** `apps/api/src/modules/spaces/solicitacoes.service.ts|pedir-alteracao|T4-clique-duplo`

### INI-012 · media · decisao · T4
- **Campo:** E-mail do convite — `apps/api/src/modules/spaces/spaces.service.ts` (convidar)
- **Pergunta de produto:** convidar o mesmo e-mail duas vezes (mesmo em chamadas separadas) deve substituir o convite anterior? Hoje ficam dois convites pendentes ativos, um EDITOR e um VIEWER (`qa-ini-a1@exemplo.test`), e o link antigo continua valendo; quem recebe o mais permissivo escolhe.
- **Evidência:** `GET /familia` lista `qa-ini-a1@exemplo.test EDITOR` e `qa-ini-a1@exemplo.test VIEWER`.
- **Assinatura:** `apps/api/src/modules/spaces/spaces.service.ts|convite-email|T4-reenvio`

### INI-013 · media · erro · T3
- **Campo:** Nome da casa, Seu nome, O que está errado — `familia.tsx:543`, `convite-familia.tsx:345`, `painel-de-lancamento.tsx:229`
- **Camadas:** o `required`/`minLength` do navegador conta espaço; a API usa `.trim()`.
- **Passos:** preencher só com espaços (3 no "O que está errado", 2 no nome da casa, 3 no nome do convite) e enviar.
- **Esperado:** aviso junto do campo, antes de enviar.
- **Obtido:** o navegador deixa passar, o envio vai à API e volta "Dados inválidos" (ver INI-001 para onde o texto aparece). No Pedir alteração o campo fica vazio após o envio, sem destaque.
- **Evidência:** `checkValidity() = true` para `"   "`; respostas 400.
- **Correção sugerida:** validar com o schema Zod compartilhado antes do `mutate` e apontar o campo.
- **Assinatura:** `apps/web/src/pages/familia.tsx|nome-da-casa|T3-so-espacos`

### INI-014 · baixa · erro · T7
- **Campo:** Renomear casa — `apps/web/src/pages/familia.tsx:517-524`
- **Passos:** provocar o erro (nome `  `), fechar o painel, reabrir.
- **Obtido:** o painel reabre com "Dados inválidos" do envio anterior; `setErro(null)` nunca é chamado.
- **Evidência:** `document.body.innerText.includes('Dados inválidos')` verdadeiro após reabrir.
- **Correção sugerida:** limpar `erro` ao abrir/fechar e ao digitar.
- **Assinatura:** `apps/web/src/pages/familia.tsx|renomear-erro|T7-erro-persiste`

### INI-015 · baixa · erro · T6
- **Campo:** WhatsApp — `packages/shared/src/schemas/pessoa.ts:19-36`
- **Camadas:** a máscara do front barra letras; a API remove o que não é dígito e, se sobrar vazio, trata como "sem telefone".
- **Passos:** `POST /familia/convites` com `telefone: "abc"`, `"🏠"`, `"  "`.
- **Obtido:** 201, convite sem número (link `wa.me/?text=…`), sem aviso. Pelo teclado do front não chega lá; chega por colagem em navegador sem máscara ou integração.
- **Evidência:** `urlDoWhatsApp` sem número nas três respostas.
- **Assinatura:** `packages/shared/src/schemas/pessoa.ts|whatsapp|T2-tipos`

### INI-016 · baixa · erro · T8
- **Campo:** todos os `Input`/`Select`/`textarea` — `apps/web/src/components/ui/campo.tsx` (`baseDoControle`)
- **Obtido:** fonte computada de 14 px em campo de texto, telefone e textarea. O Safari do iOS dá zoom ao focar campo menor que 16 px (**a confirmar** num iPhone).
- **Evidência:** `getComputedStyle(...).fontSize = "14px"`.
- **Correção sugerida:** `text-base` (16 px) no celular e `sm:text-sm`.
- **Assinatura:** `apps/web/src/components/ui/campo.tsx|inputs|T8-celular`

### INI-017 · baixa · erro · T8
- **Campo:** Aceites (Termos e Privacidade) — `apps/web/src/components/aceite-de-termos.tsx`
- **Obtido:** a linha clicável de cada aceite mede 28 px de altura (checkbox 16 px) em 375×812; o alvo mínimo do projeto é 44 px.
- **Evidência:** `label.getBoundingClientRect().height = 28`.
- **Assinatura:** `apps/web/src/components/aceite-de-termos.tsx|aceites|T8-alvo-de-toque`

### INI-018 · baixa · sugestao · T1
- **Campo:** Nome da casa — `familia.tsx:494`, `:543`
- **Obtido:** o `maxLength=60` corta em silêncio o que a pessoa digita/cola (115 digitados viram 60), sem contador nem aviso. Está alinhado com a API; falta só avisar.
- **Assinatura:** `apps/web/src/pages/familia.tsx|nome-da-casa|T1-contador`

### INI-019 · baixa · sugestao · T8
- **Campo:** Papel do convite — `familia.tsx:372-378`
- **Obtido:** em 375 px a opção selecionada mostra "Editor — Lança, edita, importa fatur" cortada; o papel não fica legível sem abrir a lista.
- **Correção sugerida:** só o rótulo na opção, e a descrição como texto de apoio abaixo (já existe na lista da tela).
- **Assinatura:** `apps/web/src/pages/familia.tsx|papel-do-convite|T8-texto-cortado`

### INI-020 · media · erro · T1
- **Campo:** Valor (Pedir alteração) — `packages/shared/src/schemas/lancamento.ts:11-14`
- **Camadas:** front `type=number` sem `max` · API regex `^\d+(\.\d{1,2})?$` sem limite · banco `Decimal(14,2)` (`schema.prisma:469`).
- **Passos:** colaborador pede `valor: "999999999999999999999999999999"` (201); o dono clica "Aprovar e aplicar".
- **Esperado:** o pedido é recusado na criação com mensagem.
- **Obtido:** o pedido é aceito, a aprovação devolve 500 "Erro interno" e o pedido continua pendente para sempre (o dono vê erro genérico). 
- **Evidência:** `POST /solicitacoes/:id/aprovar` → 500.
- **Correção sugerida:** `.max` de 12 dígitos inteiros no `valorSchema` e `max` no input.
- **Assinatura:** `packages/shared/src/schemas/lancamento.ts|valor|T1-tamanho`

### INI-021 · baixa · erro · T6
- **Campo:** Vencimento (Pedir alteração) — `packages/shared/src/schemas/lancamento.ts:20`
- **Camadas:** `z.coerce.date()` aceita `"2026-02-31"` e o JS vira `2026-03-03`.
- **Obtido:** pedido de alteração `vencimento: "2026-02-31"` criado e aprovado; o vencimento muda para 03/03 sem aviso. Pelo `type=date` do front a data inválida não é digitável, então só a API.
- **Evidência:** alteração aprovada exibida como `Vencimento: 2026-03-03T00:00:00.000Z`.
- **Assinatura:** `packages/shared/src/schemas/lancamento.ts|vencimento|T6-data-invalida`

## Não testado
- Observação (Pedir alteração) — T2 e Categoria / Para quem — T1/T2 pela tela: o painel foi aberto como colaborador num lançamento já liberado pelo dono; ficou fora o ciclo completo de cada select com valores forjados na tela.
- Fluxo do aceite logado (`/convite-familia/:token/entrar`) com e-mail diferente do convite pela tela: coberto só pela API (aceitou o colaborador certo) e pelo código (`convite-familia.tsx:309-317`).
- Zoom do iOS (INI-016) e teclado do celular em aparelho real: só o `inputMode` e a fonte foram medidos no emulador do navegador embutido.
- Busca global achar casa/membro com nome estranho: não é tela do escopo.
- T5 (sair no meio) foi feito no Renomear e no convite público (recarregar volta à tela coerente, sem perder o token); a perda do que foi digitado ao recarregar é o comportamento esperado de qualquer formulário não persistido.
- Achado sem classificação nova: a sessão do navegador embutido é compartilhada com outro agente (cookie único em `localhost`); troquei de conta (dono/colaborador) na minha aba, o que pode ter derrubado a sessão do outro agente em algum momento.

## Dados de teste criados
- contas: `qa-ini-dono@exemplo.test`, `qa-ini-colab@exemplo.test`, `qa-ini-novo1@exemplo.test` (nome invisível), `qa-ini-novo2@exemplo.test` (nome de 5.007 caracteres), `qa-ini-novo4@exemplo.test`
- casas: "qa-ini-Casa Dono" (id `1c152361-e89f-4013-9b58-b96c9e691ade`), "Casa de qa-ini-dono"/"Casa de qa-ini-colab" e 11 casas `qa-ini-…` criadas pelos testes de nome (emoji, HTML, RTL, caracteres especiais, nome invisível `​​​`, `qa-ini-clique duplo casa` ×2)
- 14 convites pendentes `qa-ini-*@exemplo.test` na casa do dono (incluindo 2 para `qa-ini-clique2@exemplo.test` e 2 para `qa-ini-a1@exemplo.test`)
- lançamento `qa-ini-conta luz` (alterado várias vezes por solicitações aprovadas) e cerca de 25 solicitações de alteração (aprovadas, recusadas) do colaborador
- liberação de visão do dono para o colaborador
- evidências: `INI-titulo-estoura.jpg`, `INI-membro-nome-invisivel.jpg` nesta pasta
