import { CaretDown, MagnifyingGlass } from '@phosphor-icons/react';
import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { createPortal } from 'react-dom';
import { cn } from '@/lib/utils';
import { baseDoControle } from '@/components/ui/campo';
import { PontoDeCor } from '@/components/ui/ponto-de-cor';

export interface OpcaoDoCombobox {
  valor: string;
  rotulo: string;
  /** Cor do ponto. Só aparece quando `ponto` é verdadeiro; sem cor, o ponto fica cinza. */
  cor?: string | null;
  ponto?: boolean;
  /**
   * Opção de ação, como "+ Cadastrar". Não some com a busca: quem procura "farmácia" e não
   * acha é justamente quem precisa cadastrar.
   */
  fixa?: boolean;
}

interface Posicao {
  esquerda: number;
  largura: number;
  topo?: number;
  base?: number;
  alturaMaxima: number;
}

const MARGEM = 8;
const ALTURA_DESEJADA = 340;

/** "Remédio" e "remedio" são a mesma busca. */
function normalizar(texto: string) {
  return texto.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();
}

/**
 * Lista suspensa com busca e ponto colorido em cada opção.
 *
 * O `select` nativo desenha só texto e não filtra; com vinte categorias, achar uma é rolar. Aqui
 * digitar filtra, e a cor de cada uma aparece na lista — que é o que ajuda a escolher.
 *
 * A lista vai para o `body` com posição fixa: dentro de um painel com rolagem ela seria cortada
 * pela borda da área, e um campo perto do rodapé teria as opções escondidas. Abre para cima
 * quando embaixo não cabe.
 *
 * O foco vai para a busca só com ponteiro preciso. No celular, focar abriria o teclado por cima
 * da lista antes de a pessoa decidir se quer digitar.
 */
export function Combobox({
  valor,
  aoMudar,
  opcoes,
  rotulo,
  placeholderDaBusca = 'Buscar…',
  textoVazio = 'Nada encontrado',
}: {
  valor: string;
  aoMudar: (valor: string) => void;
  opcoes: OpcaoDoCombobox[];
  rotulo: string;
  placeholderDaBusca?: string;
  textoVazio?: string;
}) {
  const [aberto, setAberto] = useState(false);
  const [posicao, setPosicao] = useState<Posicao | null>(null);
  const [busca, setBusca] = useState('');
  const [ativa, setAtiva] = useState(0);
  const botao = useRef<HTMLButtonElement>(null);
  const campoDeBusca = useRef<HTMLInputElement>(null);
  const lista = useRef<HTMLUListElement>(null);

  const escolhida = opcoes.find((opcao) => opcao.valor === valor) ?? opcoes[0];

  const visiveis = useMemo(() => {
    const termo = normalizar(busca);

    if (!termo) return opcoes;

    return opcoes.filter((opcao) => opcao.fixa || normalizar(opcao.rotulo).includes(termo));
  }, [opcoes, busca]);

  const semResultado = busca.trim() !== '' && visiveis.every((opcao) => opcao.fixa);

  const abrir = () => {
    const caixa = botao.current?.getBoundingClientRect();

    if (!caixa) return;

    const embaixo = window.innerHeight - caixa.bottom - MARGEM;
    const emCima = caixa.top - MARGEM;
    const paraCima = embaixo < ALTURA_DESEJADA && emCima > embaixo;

    setPosicao({
      esquerda: caixa.left,
      largura: caixa.width,
      alturaMaxima: Math.min(ALTURA_DESEJADA, paraCima ? emCima : embaixo),
      ...(paraCima ? { base: window.innerHeight - caixa.top + 4 } : { topo: caixa.bottom + 4 }),
    });
    setBusca('');
    setAtiva(Math.max(0, opcoes.indexOf(escolhida!)));
    setAberto(true);
  };

  const fechar = () => {
    setAberto(false);
    botao.current?.focus();
  };

  const escolher = (opcao: OpcaoDoCombobox) => {
    aoMudar(opcao.valor);
    fechar();
  };

  useEffect(() => {
    if (aberto && window.matchMedia('(pointer: fine)').matches) campoDeBusca.current?.focus();
  }, [aberto]);

  useEffect(() => {
    if (!aberto) return;

    const aoTeclar = (evento: globalThis.KeyboardEvent) => {
      // Na captura e engolido: o painel em volta fecha inteiro no Escape, e o que a pessoa
      // quer é só recolher a lista.
      if (evento.key === 'Escape') {
        evento.stopImmediatePropagation();
        evento.preventDefault();
        fechar();
      }
    };

    const aoRolar = (evento: Event) => {
      // Rolar a lista não fecha; rolar a página, sim — a lista fixa ficaria solta do campo.
      if (!lista.current?.contains(evento.target as Node)) setAberto(false);
    };

    const aoRedimensionar = () => setAberto(false);

    document.addEventListener('keydown', aoTeclar, true);
    window.addEventListener('scroll', aoRolar, true);
    window.addEventListener('resize', aoRedimensionar);

    return () => {
      document.removeEventListener('keydown', aoTeclar, true);
      window.removeEventListener('scroll', aoRolar, true);
      window.removeEventListener('resize', aoRedimensionar);
    };
  }, [aberto]);

  useEffect(() => {
    if (aberto) lista.current?.children[ativa]?.scrollIntoView({ block: 'nearest' });
  }, [aberto, ativa]);

  const aoTeclarNoBotao = (evento: KeyboardEvent) => {
    if (!aberto && ['ArrowDown', 'ArrowUp'].includes(evento.key)) {
      evento.preventDefault();
      abrir();
    }
  };

  const aoTeclarNaBusca = (evento: KeyboardEvent) => {
    if (evento.key === 'ArrowDown') {
      evento.preventDefault();
      setAtiva((atual) => Math.min(atual + 1, visiveis.length - 1));
    } else if (evento.key === 'ArrowUp') {
      evento.preventDefault();
      setAtiva((atual) => Math.max(atual - 1, 0));
    } else if (evento.key === 'Enter') {
      // Enter não pode subir para o formulário em volta e enviá-lo.
      evento.preventDefault();
      const opcao = visiveis[ativa];
      if (opcao) escolher(opcao);
    } else if (evento.key === 'Tab') {
      setAberto(false);
    }
  };

  return (
    <>
      <button
        ref={botao}
        type="button"
        role="combobox"
        aria-label={rotulo}
        aria-expanded={aberto}
        aria-haspopup="listbox"
        onClick={() => (aberto ? fechar() : abrir())}
        onKeyDown={aoTeclarNoBotao}
        className={cn(baseDoControle, 'flex cursor-pointer items-center gap-2 text-left')}
      >
        {escolhida?.ponto && <PontoDeCor cor={escolhida.cor ?? null} />}
        <span className="min-w-0 flex-1 truncate">{escolhida?.rotulo}</span>
        <CaretDown size={14} aria-hidden className="shrink-0 text-texto-suave" />
      </button>

      {aberto &&
        posicao &&
        createPortal(
          <>
            <button
              type="button"
              aria-hidden
              tabIndex={-1}
              onClick={() => setAberto(false)}
              className="fixed inset-0 z-[60] cursor-default"
            />

            <div
              style={{
                left: posicao.esquerda,
                width: posicao.largura,
                top: posicao.topo,
                bottom: posicao.base,
                maxHeight: posicao.alturaMaxima,
              }}
              className="fixed z-[70] flex flex-col rounded-padrao border border-borda bg-superficie shadow-lg"
            >
              <div className="flex shrink-0 items-center gap-2 border-b border-borda px-3">
                <MagnifyingGlass size={16} aria-hidden className="shrink-0 text-texto-suave" />
                <input
                  ref={campoDeBusca}
                  value={busca}
                  onChange={(evento) => {
                    setBusca(evento.target.value);
                    setAtiva(0);
                  }}
                  onKeyDown={aoTeclarNaBusca}
                  placeholder={placeholderDaBusca}
                  aria-label={placeholderDaBusca}
                  autoComplete="off"
                  className="min-h-11 w-full bg-transparent text-sm text-texto placeholder:text-texto-suave focus:outline-none"
                />
              </div>

              <ul
                ref={lista}
                role="listbox"
                aria-label={rotulo}
                className="flex min-h-0 flex-1 flex-col overflow-y-auto p-1"
              >
                {visiveis.map((opcao, indice) => (
                  <li
                    key={opcao.valor}
                    role="option"
                    aria-selected={opcao.valor === valor}
                    onClick={() => escolher(opcao)}
                    onMouseEnter={() => setAtiva(indice)}
                    className={cn(
                      'flex min-h-11 shrink-0 cursor-pointer items-center gap-2 rounded-md px-3 text-sm text-texto',
                      indice === ativa && 'bg-superficie-2',
                      opcao.valor === valor && 'font-medium',
                    )}
                  >
                    {opcao.ponto && <PontoDeCor cor={opcao.cor ?? null} />}
                    <span className="min-w-0 flex-1 truncate">{opcao.rotulo}</span>
                  </li>
                ))}

                {semResultado && (
                  <li className="px-3 py-2 text-sm text-texto-suave" role="presentation">
                    {textoVazio}
                  </li>
                )}
              </ul>
            </div>
          </>,
          document.body,
        )}
    </>
  );
}
