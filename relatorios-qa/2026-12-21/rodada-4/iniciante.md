---
agente: iniciante
rodada: 4
data: 2026-12-21
escopo: familia
ambiente: http://localhost:5173 + http://localhost:4000
campos_inventariados: 44
campos_com_t1: 43
campos_com_t2: 43
testes_extras: [T3, T4, T5, T6, T7, T8, T9]
achados_erro: 7
achados_decisao: 0
achados_sugestao: 0
---

# Relatório — usuário iniciante — rodada 4

## Resumo
Os itens INI-001 a INI-010 da rodada 3 não voltaram nos caminhos testados. O grave novo é o clique duplo em "Registrar baixa": grava o pagamento em dobro (um título de R$ 10 ficou com R$ 30 confirmados). O aceite do convite pela tela, testado pela primeira vez, cria a conta e joga a pessoa na tela de login. O resto é o fechamento sem trava de papel, texto longo estourando a tela no desktop, "Atrasado" em conta que vence hoje e valor "1.000" salvo como R$ 1,00.

## Rodada 3 conferida
- INI-001 e INI-002 (clique duplo em "Confirmar fechamento" e "Fechar mês"): um POST só, corrigidos.
- INI-003 e INI-005 (limites 80/120, invisíveis, `\u0000`): corrigidos (400 ou caractere removido; sem 500).
- INI-004: "Novo rolê", "Adicionar" e despesa gravam uma vez com clique duplo; leitor não vê botões no grupo, no rolê nem em Grupos. Mensagem de erro dentro desses painéis conferida só no código. O Fechamento ficou de fora (INI-003 abaixo).
- INI-006 (nome longo no fechamento em 375 px, `scrollWidth` 375), INI-007 ("Use um dia de 1 a 31"), INI-008 (colaborador e leitor veem o nome do dono, não "Eu"), INI-009 ("pediu em 21/12/2026" às 23h local), INI-010 ("Dezembro de 2026"; o plural foi conferido no código): corrigidos.
- INI-011 e INI-012 (sugestões): não retestadas.

## Cobertura

"✅ código" nas linhas da rodada 3 que não repeti: o schema é o mesmo e a tela já tinha sido conferida.

| Tela | Campo | Arquivo | T1 | T2 | Extras |
|---|---|---|---|---|---|
| Família › Renomear | Nome da casa | `familia.tsx` | ✅ código | ✅ código | — |
| Família › Minhas casas | Nova casa | `familia.tsx` | ✅ tela+API | ✅ tela+API | T4 T7 |
| Família › Convidar | E-mail | `familia.tsx` | ✅ tela+API | ✅ tela+API | T4 T6 T7 |
| Família › Convidar | Papel | `familia.tsx` | ✅ tela+API | ✅ tela+API | — |
| Família › Convidar | WhatsApp | `familia.tsx` | ✅ API | ✅ API | T6 T7 |
| Família › Convidar | Vincular pessoa | `familia.tsx` | ✅ API | ✅ API | — |
| Família | Papel do membro | `familia.tsx` | ✅ código | ✅ código | — |
| Família | Visão | `familia.tsx` | ✅ API | ✅ API | — |
| Família | Tornar padrão | `familia.tsx` | ✅ API | ✅ API | — |
| Seletor de casa | `x-espaco` | `seletor-de-espaco.tsx` | ✅ API | ✅ API | — |
| Convite público | Nome | `convite-familia.tsx` | ✅ tela | ✅ tela | T3 T4 T7 |
| Convite público | Senha/Repita | `convite-familia.tsx` | ✅ tela | ✅ tela | T7 |
| Convite público | Aceites | `convite-familia.tsx` | ✅ tela | ✅ tela | — |
| Solicitações | Observação da decisão | `solicitacoes.tsx` | ✅ API | ✅ API | T4 |
| Pedir alteração | O que está errado | `painel-de-lancamento.tsx` | ✅ tela+API | ✅ tela+API | T4 |
| Pedir alteração | Descrição | idem | ✅ API | ✅ API | — |
| Pedir alteração | Valor | idem | ✅ tela+API | ✅ tela+API | — |
| Pedir alteração | Vencimento | idem | ✅ API | ✅ API | — |
| Pedir alteração | Forma | idem | ✅ API | ✅ API | — |
| Pedir alteração | Observação | idem | ✅ API | ✅ API | — |
| Pedir alteração | Categoria | `seletor-de-categoria.tsx` | ✅ API | ✅ API | — |
| Pedir alteração | Para quem | `seletor-de-pessoa.tsx` | ✅ tela | ✅ tela | — |
| Grupos › Novo grupo | Nome | `grupos.tsx` | ✅ tela+API | ✅ tela+API | T4 T8 |
| Grupo | Mês | `grupo.tsx` | ✅ tela+API | ✅ tela+API | T7 |
| Grupo › Adicionar | Pessoa | `grupo.tsx` | ✅ tela+API | ✅ tela+API | T4 |
| Grupo › Novo rolê | Nome | `grupo.tsx` | ✅ tela+API | ✅ tela+API | T4 T8 |
| Grupo › Novo rolê | Data | `grupo.tsx` | ✅ tela+API | ✅ tela+API | — |
| Rolê › Nova despesa | Descrição | `role.tsx` | ✅ tela+API | ✅ tela+API | T4 |
| Rolê › Nova despesa | Valor | `role.tsx` | ✅ tela+API | ✅ tela+API | T6 |
| Rolê › Nova despesa | Quem pagou | `role.tsx` | ✅ API | ✅ API | — |
| Rolê › Nova despesa | Forma | `role.tsx` | ✅ API | ✅ API | — |
| Fechamento | Mês (URL) | `fechamento.tsx` | ✅ API | ✅ API | — |
| Fechamento | Caixas de inclusão | `fechamento.tsx` | ✅ código | ✅ código | — |
| Fechamento | Acertar todo mês | `fechamento.tsx` | ✅ tela+API | ✅ tela+API | T7 |
| Fechamento | Dia do mês | `fechamento.tsx` | ✅ tela+API | ✅ tela+API | T7 |
| Quitação | Data | `painel-quitacao.tsx` | ✅ API | ✅ API | — |
| Quitação | Lançar diferença | `painel-quitacao.tsx` | ✅ tela | ✅ tela | T4 |
| Quitação | Descrição do acerto | `painel-quitacao.tsx` | ✅ tela+API | ✅ tela+API | T4 T7 |
| Quitação | Vencimento | `painel-quitacao.tsx` | ✅ API | ✅ API | — |
| Quitação | Forma | `painel-quitacao.tsx` | ✅ API | ✅ API | — |
| Dar baixa | Data | `lista-de-lancamentos.tsx` | ✅ API | ✅ API | T4 |
| Dar baixa | Valor pago | `lista-de-lancamentos.tsx` | ✅ API | ✅ API | T4 |
| Dar baixa | Conta | `lista-de-lancamentos.tsx` | ✅ API | ✅ API | — |
| Dar baixa | Desconto/parte | `lista-de-lancamentos.tsx` | ⛔ não exercitado | ⛔ não exercitado | — |

## Achados

### INI-001 · critica · erro · T4
- **Campo:** "Registrar baixa" (inclui o pagamento declarado por quem está fora) — `apps/api/src/modules/entries/entries.service.ts` (`darBaixa`, por volta da linha 1020) e `apps/web/src/features/lancamentos/lista-de-lancamentos.tsx` (`PainelDeBaixa`, linha 699)
- **Camadas:** front só com `disabled={darBaixa.isPending}`, sem `useEnvioUnico` · a API calcula o `restante` a partir dos pagamentos lidos FORA da transação e não trava a obrigação.
- **Passos:** 1. Entrar como o amigo ligado à ficha. 2. A pagar › Dar baixa em um título de R$ 25. 3. Dois cliques em "Registrar baixa".
- **Esperado:** um pagamento; o segundo é recusado.
- **Obtido:** dois POST 200 e "Pagamentos (2)", dois de R$ 25 pendentes. Com três chamadas paralelas, um título de R$ 10 recebeu 3 declarações; o dono confirmou as três (200, 200, 200) e o título ficou `SETTLED` com R$ 30 confirmados. O dono também duplica: duas baixas paralelas no título próprio de R$ 10 gravaram dois pagamentos confirmados de R$ 10.
- **Evidência:** rede do navegador (dois `POST /lancamentos/:id/baixa 200`); `GET /lancamentos` com os pagamentos repetidos.
- **Correção sugerida:** travar a obrigação (`FOR UPDATE`) e reler os pagamentos dentro da transação, como nos fechamentos; `useEnvioUnico` no painel.
- **Assinatura:** `apps/api/src/modules/entries/entries.service.ts|dar-baixa|T4-duplo`

### INI-002 · alta · erro · T7
- **Campo:** "Criar conta e entrar" do convite da família — `apps/web/src/pages/convite-familia.tsx` (`aoEntrar`, linha 68)
- **Passos:** 1. Sem sessão, abrir o link do convite. 2. Preencher e enviar. Reproduzido duas vezes (clique duplo e clique simples).
- **Esperado:** entrar em `/app/familia`, como o botão promete.
- **Obtido:** a tela vai para `/entrar`, em branco, sem mensagem. A conta foi criada e a sessão existe (`GET /auth/eu` 200 ainda na tela de login). A pessoa acha que falhou; o link já foi usado.
- **Evidência:** `POST /convite-familia/:token/aceitar 200`, seguido de URL `/entrar`. Causa provável (leitura do código): `clienteDeQuery.clear()` sem repor a `['sessao']` antes de navegar, e `RotaProtegida` vê usuário nulo. O caminho "já logado › Entrar na família" funciona.
- **Correção sugerida:** `setQueryData(['sessao'], usuario)` com a resposta do aceite, depois do `clear()`.
- **Assinatura:** `apps/web/src/pages/convite-familia.tsx|criar-conta|T7-cai-no-login`

### INI-003 · media · erro · T7
- **Campo:** "Acertar as contas todo mês" e "Quitar" para quem só lê — `apps/web/src/pages/fechamento.tsx` (`Agenda`, linha 672; não usa `usePapel`)
- **Passos:** 1. Como leitor com uma dívida na casa, abrir o Fechamento do dono. 2. Marcar a caixa. 3. "Quitar 1 conta" › "Confirmar fechamento".
- **Esperado:** controles ausentes para quem não pode, como no grupo e no rolê.
- **Obtido:** a caixa não marca e nada aparece (403 silencioso: o `erro` só é desenhado dentro de `{ativa && ...}`). O "Quitar" abre o formulário inteiro e só no fim diz "Seu papel neste espaço não permite esta ação".
- **Evidência:** `PUT .../fechamento/agenda 403` sem `role="alert"`; `POST .../quitar 403`.
- **Correção sugerida:** esconder por `podeEditar` e mostrar o erro da agenda fora do bloco `ativa`.
- **Assinatura:** `apps/web/src/pages/fechamento.tsx|agenda-e-quitacao|T7-sem-erro`

### INI-004 · media · erro · T1
- **Campo:** texto longo sem espaço, dentro do limite, no desktop — `apps/web/src/components/app-shell.tsx:160`
- **Passos:** em janela de 1024 px: (a) lançamento com descrição de 120 caracteres sem espaço, abrir A receber ou A pagar; (b) membro com nome de 80 caracteres, abrir Família.
- **Esperado:** o texto é cortado com reticências ou quebra.
- **Obtido:** `scrollWidth` 1200 px para 1024 de janela. Na lista, o valor, "Atrasado" e "Só leitura" ficam fora da tela; na Família, o seletor de papel e "Criar casa" saem cortados. Em 375 px está certo.
- **Evidência:** trocar o texto do `<p class="truncate">` por "curto" faz o `scrollWidth` voltar a 1009.
- **Correção sugerida:** `min-w-0` na coluna `flex flex-1 flex-col` do `app-shell`.
- **Assinatura:** `apps/web/src/components/app-shell.tsx|coluna-principal|T1-tamanho`

### INI-005 · media · erro · T6
- **Campo:** selo "Atrasado" — `apps/api/src/modules/entries/entries.service.ts:486` (já existia no HEAD)
- **Passos:** 1. Quitar um fechamento com vencimento do acerto = hoje (o padrão). 2. Ver o Fechamento e A receber.
- **Esperado:** conta que vence hoje não está atrasada.
- **Obtido:** "Vence 21/12/2026 · Atrasado" no próprio dia 21, em "Vencidos" e em "Atrasados de meses anteriores". Às 23h local (UTC-4), uma conta que vence dia 22 também aparece atrasada.
- **Evidência:** `dueDate < new Date()` compara a meia-noite UTC do vencimento com o instante atual; `avisos.service.ts` já compara por dia.
- **Correção sugerida:** comparar datas de calendário, no dia do usuário.
- **Assinatura:** `apps/api/src/modules/entries/entries.service.ts|atrasado|T6-fuso`

### INI-006 · media · erro · T6
- **Campo:** Valor da despesa do rolê — `apps/web/src/pages/role.tsx:235` (`type="number"`)
- **Passos:** Nova despesa › digitar `R$ 1.000,50` em Valor › Salvar.
- **Esperado:** R$ 1.000,50, ou recusa com aviso.
- **Obtido:** o campo ficou com `1.00` e a despesa foi salva como R$ 1,00, sem aviso, rateada em 4 cotas de R$ 0,25.
- **Evidência:** `input.value` = "1.00" e o cartão da despesa. A digitação foi por automação; **a confirmar** com teclado real em pt-BR. Que `type="number"` lê "1.000" como 1 é comportamento da plataforma. Os outros campos de valor `type="number"` têm o mesmo risco.
- **Correção sugerida:** campo de texto com `inputMode="decimal"` e conversão que entenda o formato brasileiro.
- **Assinatura:** `apps/web/src/pages/role.tsx|valor|T6-formato`

### INI-007 · baixa · erro · T7
- **Campo:** Mês do fechamento do grupo — `apps/web/src/pages/grupo.tsx`
- **Passos:** apagar o campo Mês.
- **Obtido:** "Não foi possível calcular", sem dizer para escolher um mês (`GET ...fechamento?periodo=` 400).
- **Esperado:** "Escolha um mês", ou voltar ao mês atual.
- **Assinatura:** `apps/web/src/pages/grupo.tsx|mes|T7-mensagem`

## Testado e sem defeito
- Clique duplo com um registro só: gerar convite, criar conta pelo convite, entrar na família, novo grupo, nova casa, adicionar participante, novo rolê, despesa, pedido de alteração, aprovar pedido, fechar mês e confirmar fechamento. Excluir despesa e remover pagamento mandam dois DELETE (200 e 404), sem erro na tela.
- "Só leitura" aparece para o colaborador com visão liberada e para o amigo de fora; o pagamento declarado pode ser removido pela tela.

## Não testado
- T5 (recarregar no meio do formulário).
- Opção "Desconto" / "Paguei só uma parte" da baixa.
- "Não recebi" e confirmação de pagamento pela tela (confirmação só pela API).
- Impressão do fechamento.

## Aviso sobre contaminação
No começo, o outro agente sobrescreveu o meu cookie jar (mesma pasta temporária). Uma leva de chamadas minhas caiu na "Casa de qa-exp-r4-dono". Ficaram lá: grupo `qa-ini-r4 grupo` (`300663f3-…`), pessoas `qa-ini-r4 Amigo de Fora` e `qa-ini-r4 longo…`, um lançamento `qa-ini-r4 emprestimo ao amigo` (`e460cea0-…`), um compartilhamento com `qa-ini-r4-fora` e o membro editor `qa-ini-r4-editor`. Nenhum achado acima usa esses dados: todos foram reproduzidos na minha casa. Se o relatório do experiente citar esses registros, são meus.

## Dados de teste criados
- contas `qa-ini-r4-dono`, `-colab`, `-viewer`, `-fora`, `-editor`, `@exemplo.test`; senha e cookies apagados
- na casa do dono (`3490ffbe-5dc5-4290-b4b5-d0564431b47a`): colaborador, leitor e o `-fora` como editor; pessoas `qa-ini-r4 …`; grupos `qa-ini-r4 …`, `ab`, `12345`, `<b>x</b>`, `محمد`; rolês, despesas, lançamentos `qa-ini-r4 …` (alguns com pagamento em dobro, do INI-001), fechamentos, convites pendentes (`-x`, `-wa`, `q@exemplo.test`)
- casas extras do dono: `ab`, `12345`, `محمد`, `<b>x</b>`, `qa-ini-r4 casa nova`
