---
agente: iniciante
rodada: 2
data: 2026-12-21
escopo: familia
ambiente: http://localhost:5173 + http://localhost:4000
campos_inventariados: 22
campos_com_t1: 22
campos_com_t2: 22
testes_extras: [T3, T4, T5, T6, T7, T8, T9]
achados_erro: 9
achados_decisao: 0
achados_sugestao: 2
---

# Relatório — usuário iniciante — rodada 2

## Resumo
As correções principais da rodada 1 se confirmaram: limites 80/60/120/500 com frase em português junto do campo, clique duplo gera um só registro, convite repetido substitui o anterior (também com 4 envios simultâneos), U+0000 é removido e os nomes longos quebram linha em Família, Solicitações e convite público. O mais grave agora: nenhum membro da casa aparece no "Para quem", e a observação longa sem espaço estoura a lista de lançamentos no celular. Voltaram, em parte, os invisíveis, o vencimento, o WhatsApp e os campos alterados da solicitação.

## Cobertura

"tela+API" nas linhas de lista fechada ou sem campo na tela quer dizer: valores forjados pela API e controle conferido na tela.

| Tela | Campo | Arquivo | T1 | T2 | Extras |
|---|---|---|---|---|---|
| Família › Renomear | Nome da casa | `familia.tsx` PainelDeRenomear | ✅ tela+API | ✅ tela+API | T3 T4 T7 T8 T9 |
| Família › Minhas casas | Nova casa | `familia.tsx` OutrasCasas | ✅ tela+API | ✅ tela+API | T3 T4 T7 T8 |
| Família › Convidar | E-mail | `familia.tsx` | ✅ tela+API | ✅ tela+API | T4 T6 T7 T8 |
| Família › Convidar | Papel do convite | `familia.tsx` | ✅ API | ✅ API | T8 |
| Família › Convidar | WhatsApp | `familia.tsx` | ✅ tela+API | ✅ tela+API | T6 T7 T8 |
| Família › Convidar | Vincular pessoa | `familia.tsx` | ✅ API | ✅ API | — |
| Família › Quem participa | Papel do membro | `familia.tsx` | ✅ API | ✅ API | T8 (último dono protegido) |
| Família › Visão | Interruptor | `familia.tsx` | ✅ API | ✅ API | T8 |
| Família › Minhas casas | Tornar padrão | `familia.tsx` | ✅ API | ✅ API | T8 |
| Seletor de casa | Casa ativa (`x-espaco`) | `seletor-de-espaco.tsx` | ✅ tela+API | ✅ tela+API | T8 |
| Convite público | Seu nome | `convite-familia.tsx` | ✅ tela+API | ✅ tela+API | T3 T7 T8 |
| Convite público | Senha / Repita | `convite-familia.tsx` | ✅ tela+API | ✅ tela+API | T7 T8 |
| Convite público | Aceites | `convite-familia.tsx` | ✅ API | ✅ API | T8 |
| Solicitações | Observação da decisão (sem campo na tela) | `solicitacoes.tsx` | ✅ API | ✅ API | T4 (aprovar) |
| Pedir alteração | O que está errado | `painel-de-lancamento.tsx` | ✅ tela+API | ✅ tela+API | T3 T4 T7 T8 |
| Pedir alteração | Descrição | `painel-de-lancamento.tsx` | ✅ tela+API | ✅ tela+API | T3 T7 |
| Pedir alteração | Valor | `painel-de-lancamento.tsx` | ✅ tela+API | ✅ tela+API | T6 T7 T8 |
| Pedir alteração | Vencimento | `painel-de-lancamento.tsx` | ✅ API | ✅ API | T6 |
| Pedir alteração | Forma de pagamento | `painel-de-lancamento.tsx` | ✅ API | ✅ API | T8 |
| Pedir alteração | Observação | `painel-de-lancamento.tsx` | ✅ tela+API | ✅ tela+API | T8 |
| Pedir alteração | Categoria | `seletor-de-categoria.tsx` | ✅ tela+API | ✅ tela+API | T7 |
| Pedir alteração | Para quem | `seletor-de-pessoa.tsx` | ✅ tela+API | ✅ tela+API | T7 T8 |

## Achados

### INI-001 · alta · erro · T9
- **Campo:** Para quem / De quem — `apps/web/src/features/pessoas/seletor-de-pessoa.tsx:114`
- **Camadas:** front filtra `pessoa.editavel` · API `people.service.ts` (`editavel: !pessoa.userId || !membros.has(...)`; antes era só a ficha do próprio dono) · a API aceita membro como `pessoaId`.
- **Passos:** casa com 5 membros; como colaborador, abrir "Pedir alteração" e olhar "Para quem".
- **Esperado:** dá para escolher um membro da família ("não fui eu, foi fulano").
- **Obtido:** só "Ninguém" e "+ Cadastrar pessoa…". `GET /pessoas` devolve as 5 fichas, todas com `editavel:false`. `POST /lancamentos` com o `pessoaId` de um membro devolve 201.
- **Evidência:** opções do select no DOM; respostas da API. O mesmo filtro está em `pages/fatura.tsx:502` e `features/cartao/assistente-de-importacao.tsx:682` (leitura do código, a confirmar).
- **Correção sugerida:** filtrar o seletor por "não é a minha ficha", e não por `editavel` (que serve para editar/excluir a ficha).
- **Assinatura:** `apps/web/src/features/pessoas/seletor-de-pessoa.tsx|para-quem|T9-membro-nao-selecionavel`

### INI-002 · alta · erro · T1
- **Campo:** Observação (exibida na lista) — `apps/web/src/features/lancamentos/lista-de-lancamentos.tsx:167`
- **Camadas:** front/API até 500 · `<p className="whitespace-pre-line ...">` sem quebra de palavra.
- **Passos:** lançamento com observação de 500 caracteres sem espaço; abrir A pagar em 375×812.
- **Esperado:** o texto quebra dentro do cartão.
- **Obtido:** `scrollWidth` do documento 3612 px; a barra inferior vai a 1501 px; o painel "Pedir alteração" aberto nessa tela passa a ter 1499 px e fica cortado.
- **Evidência:** `INI-002-observacao.jpg`; medições no DOM. `pagamento.observacao` (linha 616) também não tem quebra (a confirmar).
- **Correção sugerida:** `wrap-anywhere` nos dois parágrafos.
- **Assinatura:** `apps/web/src/features/lancamentos/lista-de-lancamentos.tsx|observacao|T1-tamanho`

### INI-003 · media · erro · T2
- **Campo:** Nome da casa, O que está errado, Descrição — `packages/shared/src/texto.ts` (`INVISIVEIS`). Reincidência parcial.
- **Camadas:** a lista cobre U+200B–200D, U+2060, U+FEFF, U+00AD; ficam de fora U+200E/200F/202E, U+2061–2064, U+180E, U+2800, U+3164.
- **Passos:** `POST /espacos {"nome":"\u3164\u3164"}` (idem com os demais); renomear pela tela com `\u3164\u3164`.
- **Esperado:** "Informe o nome".
- **Obtido:** 201/200; título da página e opção do seletor em branco. Mensagem de solicitação e descrição com esses caracteres também são aceitas. `qa-ini-\u202eabc` é aceito e inverte o texto seguinte (só API).
- **Evidência:** `INI-003-nome-invisivel.jpg`; respostas 201.
- **Correção sugerida:** exigir ao menos um caractere visível (letra, número, símbolo ou emoji) e remover os controles de direção U+202A–202E e U+2066–2069.
- **Assinatura:** `packages/shared/src/schemas/espaco.ts|nome-da-casa|T2-invisiveis`

### INI-004 · media · erro · T7
- **Campo:** texto de quem decide — `apps/web/src/pages/solicitacoes.tsx:99` e `packages/shared/src/schemas/espaco.ts:23`
- **Camadas:** a regra da API (e `Docs/familia.md`) é "só quem está no lançamento"; os textos dizem "quem lançou ou um dono".
- **Passos:** abrir Solicitações; abrir a lista de papéis em Família; abrir o convite público de colaborador.
- **Esperado:** "quem está no lançamento aprova ou recusa" (como já diz o painel Pedir alteração).
- **Obtido:** "Quem lançou ou um dono da casa decide." / "quem lançou ou um dono decide."
- **Evidência:** texto nas três telas.
- **Assinatura:** `apps/web/src/pages/solicitacoes.tsx|quem-decide|T7-texto`

### INI-005 · media · erro · T7
- **Campo:** Categoria e Para quem no Pedir alteração — `painel-de-lancamento.tsx` (`SeletorDeCategoria`, `SeletorDePessoa`)
- **Passos:** como colaborador, Pedir alteração › Categoria › "+ Cadastrar categoria…" › digitar e Enter.
- **Esperado:** a opção não é oferecida a quem não pode cadastrar.
- **Obtido:** `POST /categorias` → 403 "Seu papel neste espaço não permite esta ação". "+ Cadastrar pessoa…" também aparece (`POST /pessoas` como colaborador → 403).
- **Evidência:** tela e rede.
- **Assinatura:** `apps/web/src/features/lancamentos/painel-de-lancamento.tsx|categoria-pessoa|T7-acao-proibida`

### INI-006 · media · erro · T2
- **Campo:** Solicitações, campos alterados — `apps/web/src/pages/solicitacoes.tsx` (`valorLegivel`). Reincidência parcial.
- **Passos:** pedir troca de categoria e de pessoa; o dono abre Solicitações.
- **Esperado:** o nome da categoria e da pessoa propostas.
- **Obtido:** "Pessoa: trocar" e "Categoria: trocar"; o dono aprova sem saber para quem ou para qual.
- **Evidência:** texto do cartão com os botões "Aprovar e aplicar" e "Recusar". Data, valor e forma agora aparecem formatados.
- **Assinatura:** `apps/web/src/pages/solicitacoes.tsx|campos-alterados|T2-formato`

### INI-007 · media · erro · T1
- **Campo:** texto de ajuda dos campos — `apps/web/src/components/ui/campo.tsx:43`
- **Passos:** lançamento com contraparte de 80 caracteres sem espaço › Pedir alteração em 375 px.
- **Esperado:** "Hoje é …" quebra a linha.
- **Obtido:** parágrafo com `scrollWidth` 480 contra 334; texto cortado na borda do painel.
- **Evidência:** medição e tela.
- **Correção sugerida:** `wrap-anywhere` no auxílio e no erro do `Campo`.
- **Assinatura:** `apps/web/src/components/ui/campo.tsx|auxilio|T1-tamanho`

### INI-008 · media · erro · T6
- **Campo:** Vencimento (Pedir alteração) — `packages/shared/src/texto.ts` (`dataSchema`). Reincidência parcial; só pela API.
- **Passos:** `POST /solicitacoes` com `alteracoes.vencimento`.
- **Obtido:** `" 2026-02-31"` (espaço na frente) → 201, vira 2026-03-03; `"+275760-09-13"` e `"-000001-01-01"` → 500 "Erro interno"; `"1"` → 201, vira 01/01/2001 (aprovado e aplicado).
- **Esperado:** 400 "Data inválida".
- **Evidência:** respostas da API. `2026-02-31` sem espaço agora é recusado.
- **Correção sugerida:** exigir o formato `AAAA-MM-DD` (com `trim`) e um intervalo de anos.
- **Assinatura:** `packages/shared/src/schemas/lancamento.ts|vencimento|T6-data-invalida`

### INI-009 · baixa · erro · T2
- **Campo:** WhatsApp — `packages/shared/src/schemas/pessoa.ts` (`telefoneSchema`). Resto do INI-015; só pela API.
- **Obtido:** `"-()"` e `"+++..."` → 201 com link `wa.me/?text=` sem número. `"abc"` e emoji agora são recusados.
- **Assinatura:** `packages/shared/src/schemas/pessoa.ts|whatsapp|T2-tipos`

### INI-010 · baixa · sugestao · T7
- **Campo:** Convidar (e-mail e WhatsApp) — `apps/web/src/pages/familia.tsx` FormularioDeConvite
- **Obtido:** o erro continua sob o campo depois de corrigido, até o próximo envio; nos outros formulários some ao digitar.
- **Assinatura:** `apps/web/src/pages/familia.tsx|convite-erro|T7-erro-persiste`

### INI-011 · baixa · sugestao · T2
- **Campo:** Categoria e Pessoa da solicitação — `solicitacoes.service.ts` (criar)
- **Obtido:** id inexistente ou de outra casa é aceito no pedido (201) e só recusado na aprovação (404); o pedido fica pendente até ser recusado. Sem vazamento observado.
- **Assinatura:** `apps/api/src/modules/spaces/solicitacoes.service.ts|categoria-pessoa|T2-id-alheio`

## Não testado
- Aceite logado com o e-mail certo pela tela (conferido o bloqueio com e-mail diferente; o aceite em si não foi refeito).
- T5 (recarregar no meio): não repetido com o formulário preenchido nesta rodada; só a volta à lista sem painel aberto.
- INI-001 nas telas de fatura e importação de CSV (fora do escopo).
- iPhone real (a fonte dos campos agora mede 16 px).

## Dados de teste criados
- contas `qa-ini-r2-dono`, `-colab`, `-viewer`, `-long`, `-ac` `@exemplo.test` (senha gerada apagada)
- casa principal do dono, renomeada para `qa-ini-ccc…` (`53477c03-d248-4ab3-909a-c6a4ad7af6de`), e várias casas `qa-ini-…` / de nome invisível do mesmo dono
- convites pendentes `qa-ini-r2-*@exemplo.test`, lançamentos `qa-ini-r2 …` e `qa-ini-ddd…`, solicitações, categorias `qa-ini-r2 …`, pessoa `qa-ini-r2 alheia`
- liberação de visão do dono para colab e viewer
- evidências: `INI-002-observacao.jpg`, `INI-003-nome-invisivel.jpg`
