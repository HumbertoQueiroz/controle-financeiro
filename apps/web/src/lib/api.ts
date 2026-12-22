const BASE = import.meta.env.VITE_API_URL ?? 'http://localhost:3333';

export interface ErroDaApi {
  codigo: string;
  mensagem: string;
  /** Frase do problema; a API passou a mandá-la também aqui, ao lado de `mensagem`. */
  erro?: string;
  /** Caminho do campo recusado (`nome`, `alteracoes.valor`), quando a API sabe qual é. */
  campo?: string;
  campos?: { campo: string; mensagem: string }[];
}

const MENSAGEM_GENERICA_DE_VALIDACAO = 'Dados inválidos';

/**
 * A frase mais útil que a resposta traz.
 *
 * Prioridade: a frase do primeiro campo recusado, depois `erro`, depois `mensagem`. A frase
 * do campo vem do schema compartilhado ("Informe o nome") e diz o que fazer; o "Dados
 * inválidos" genérico só aparece quando não veio nada melhor.
 */
function fraseDoErro(corpo: ErroDaApi): string {
  const doCampo = corpo.campos?.[0]?.mensagem;
  const geral = corpo.erro ?? corpo.mensagem;

  if (doCampo && (!geral || geral === MENSAGEM_GENERICA_DE_VALIDACAO)) return doCampo;

  return geral ?? doCampo ?? 'Não foi possível concluir';
}

export class ApiError extends Error {
  /** O campo a que o erro se refere, se a API disse. Nunca conte com ele: pode não vir. */
  readonly campo?: string;

  constructor(
    readonly status: number,
    readonly corpo: ErroDaApi,
  ) {
    super(fraseDoErro(corpo));
    this.name = 'ApiError';
    this.campo = corpo.campo ?? corpo.campos?.[0]?.campo;
  }
}

const CHAVE_DO_ESPACO = 'controle_espaco';

/**
 * O espaço (a casa) em que a pessoa está trabalhando, mandado em toda chamada.
 *
 * Mora no `localStorage`, e não na sessão do servidor, porque é escolha da aba e do aparelho:
 * a mesma pessoa pode estar na casa dos pais no computador e na própria no celular. Sem
 * escolha guardada, a API usa o espaço padrão da conta.
 */
let espacoAtivo: string | null = lerEspacoGuardado();

function lerEspacoGuardado(): string | null {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage.getItem(CHAVE_DO_ESPACO);
  } catch {
    return null;
  }
}

export function obterEspacoAtivo(): string | null {
  return espacoAtivo;
}

export function definirEspacoAtivo(id: string | null) {
  espacoAtivo = id;

  try {
    if (id) localStorage.setItem(CHAVE_DO_ESPACO, id);
    else localStorage.removeItem(CHAVE_DO_ESPACO);
  } catch {
    // Navegação privada sem storage: o espaço vale até a página recarregar, e tudo bem.
  }
}

/**
 * Cliente da API.
 *
 * `credentials: 'include'` em toda chamada porque a sessão vive num cookie httpOnly — não
 * há token em JavaScript para anexar, e é justamente isso que faz um XSS não virar roubo
 * de sessão.
 */
async function requisitar<T>(
  metodo: string,
  caminho: string,
  opcoes: { corpo?: unknown; formulario?: FormData } = {},
): Promise<T> {
  const cabecalhos: Record<string, string> = espacoAtivo ? { 'x-espaco': espacoAtivo } : {};

  if (!opcoes.formulario && opcoes.corpo !== undefined) {
    cabecalhos['Content-Type'] = 'application/json';
  }

  const resposta = await fetch(`${BASE}${caminho}`, {
    method: metodo,
    credentials: 'include',
    headers: cabecalhos,
    ...(opcoes.formulario
      ? { body: opcoes.formulario }
      : opcoes.corpo !== undefined
        ? { body: JSON.stringify(opcoes.corpo) }
        : {}),
  });

  if (resposta.status === 204) {
    return undefined as T;
  }

  const texto = await resposta.text();
  const dados = texto ? JSON.parse(texto) : null;

  // Espaço guardado de que a pessoa já não participa — saiu, ou foi tirada. Esquecer a
  // escolha e recarregar devolve a pessoa ao espaço padrão, em vez de deixá-la presa numa
  // tela de "acesso negado" que nenhum clique resolve.
  if (
    resposta.status === 403 &&
    espacoAtivo &&
    dados?.mensagem === 'Você não participa deste espaço'
  ) {
    definirEspacoAtivo(null);
    window.location.reload();
  }

  if (!resposta.ok) {
    throw new ApiError(
      resposta.status,
      dados ?? { codigo: 'ERRO', mensagem: 'Não foi possível concluir' },
    );
  }

  return dados as T;
}

export const api = {
  get: <T>(caminho: string) => requisitar<T>('GET', caminho),
  post: <T>(caminho: string, corpo?: unknown) => requisitar<T>('POST', caminho, { corpo }),
  patch: <T>(caminho: string, corpo?: unknown) => requisitar<T>('PATCH', caminho, { corpo }),
  put: <T>(caminho: string, corpo?: unknown) => requisitar<T>('PUT', caminho, { corpo }),
  delete: <T>(caminho: string) => requisitar<T>('DELETE', caminho),
  enviarArquivo: <T>(caminho: string, formulario: FormData) =>
    requisitar<T>('POST', caminho, { formulario }),
};
