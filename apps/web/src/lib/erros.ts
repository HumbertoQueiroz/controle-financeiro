import { useCallback, useRef } from 'react';
import { ApiError } from './api';

/** Um erro pronto para a tela: a frase, e o campo a que ela se refere quando se sabe qual. */
export interface ErroDeFormulario {
  mensagem: string;
  campo?: string;
}

/**
 * A falha de uma chamada, como o formulário a mostra.
 *
 * A frase é a que a API mandou — a do schema compartilhado, quando a recusa é de validação —
 * e só cai no texto padrão quando não veio frase nenhuma. Trocar a frase da API por uma
 * genérica é o que fazia toda recusa chegar como "Dados inválidos".
 */
export function erroDaFalha(falha: unknown, padrao = 'Não foi possível'): ErroDeFormulario {
  if (falha instanceof ApiError) {
    return { mensagem: falha.message || padrao, campo: falha.campo };
  }

  return { mensagem: falha instanceof Error && falha.message ? falha.message : padrao };
}

/** O erro, se for deste campo. Os formulários mostram assim a frase junto do campo que falhou. */
export function erroDoCampo(
  erro: ErroDeFormulario | null,
  ...campos: string[]
): string | undefined {
  return erro?.campo && campos.includes(erro.campo) ? erro.mensagem : undefined;
}

/** O erro, se não for de nenhum dos campos que o formulário mostra: vai para o fim do formulário. */
export function erroGeral(erro: ErroDeFormulario | null, ...campos: string[]): string | null {
  return erro && !(erro.campo && campos.includes(erro.campo)) ? erro.mensagem : null;
}

/**
 * A frase de recusa de um valor pelo schema compartilhado, ou `null` se ele passa.
 *
 * Existe porque o `required` e o `minLength` do navegador contam espaço: dois espaços passam
 * na tela e são recusados pela API, que apara antes de contar. Conferir com o mesmo schema
 * antes de enviar mostra o aviso junto do campo, sem ida ao servidor.
 */
export function recusaDoSchema(
  schema: {
    safeParse: (valor: unknown) => { success: boolean; error?: { issues: { message: string }[] } };
  },
  valor: unknown,
): string | null {
  const resultado = schema.safeParse(valor);

  return resultado.success ? null : (resultado.error?.issues[0]?.message ?? 'Valor inválido');
}

/**
 * Trava de envio: a segunda chamada é ignorada enquanto a primeira não termina.
 *
 * O `disabled={mutacao.isPending}` do botão não basta contra o clique duplo. O React Query
 * avisa a mudança de estado numa tarefa seguinte, e o segundo clique chega antes do
 * re-render que desabilitaria o botão — o resultado eram dois convites e duas casas. Uma
 * `ref` muda na hora, sem esperar render.
 *
 * O erro da ação é engolido aqui porque quem trata é o `onError` da mutação.
 */
export function useEnvioUnico() {
  const emAndamento = useRef(false);

  return useCallback((acao: () => Promise<unknown>) => {
    if (emAndamento.current) return;

    emAndamento.current = true;
    acao()
      .catch(() => undefined)
      .finally(() => {
        emAndamento.current = false;
      });
  }, []);
}
