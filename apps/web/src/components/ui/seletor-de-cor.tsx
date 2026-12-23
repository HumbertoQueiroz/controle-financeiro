import { useState } from 'react';
import { PALETA_DE_CORES } from '@controle/shared';
import { Campo } from './campo';

/** A cor que o seletor personalizado abre quando ainda não há nada escolhido. */
const COR_INICIAL = '#3b82f6';

/**
 * A paleta, mais um seletor de cor livre.
 *
 * A paleta existe porque escolher entre 24 cores prontas é mais rápido que abrir um seletor
 * e mirar num gradiente — e porque as 24 já foram escolhidas para se distinguirem entre si,
 * o que uma cor livre não garante. O seletor livre existe porque nenhuma paleta cobre o azul
 * exato do time de alguém.
 *
 * O valor vive num `input` escondido em vez de num `radio` por cor: com radios, a cor livre
 * precisaria de um radio cujo `value` muda enquanto a pessoa arrasta o seletor, e o navegador
 * desmarca um radio quando o `value` dele troca. Um campo escondido guarda a escolha venha
 * ela de onde vier.
 */
export function SeletorDeCor({
  atual,
  auxilio,
  rotulo = 'Cor',
  aoMudar,
}: {
  atual?: string | null;
  auxilio?: string;
  rotulo?: string;
  /**
   * Fora de um `form` (o cadastro na hora, dentro da importação), quem usa o seletor quer a
   * cor no estado e não num campo escondido: um `name="cor"` ali iria parar no formulário
   * de fora.
   */
  aoMudar?: (cor: string) => void;
}) {
  const daPaleta = (cor: string | null | undefined): boolean =>
    Boolean(cor) && (PALETA_DE_CORES as readonly string[]).includes(cor!);

  const [valor, setValorInterno] = useState(atual ?? '');
  const setValor = (cor: string) => {
    setValorInterno(cor);
    aoMudar?.(cor);
  };
  // A cor livre começa na atual quando ela não está na paleta: editar quem já tem uma cor
  // personalizada precisa mostrá-la, senão o seletor abre noutra e a escolha parece perdida.
  const [livre, setLivre] = useState(atual && !daPaleta(atual) ? atual : COR_INICIAL);

  return (
    <Campo rotulo={rotulo} auxilio={auxilio}>
      {(id) => (
        <div className="flex flex-col gap-2">
          {!aoMudar && <input type="hidden" name="cor" value={valor} />}

          <div id={id} role="radiogroup" aria-label={rotulo} className="flex flex-wrap gap-1">
            {PALETA_DE_CORES.map((cor, indice) => (
              <button
                key={cor}
                type="button"
                role="radio"
                aria-checked={valor === cor}
                aria-label={`Cor ${indice + 1}`}
                onClick={() => setValor(cor)}
                className="flex size-11 items-center justify-center rounded-padrao transition-transform hover:scale-110"
              >
                <span
                  aria-hidden
                  className={`size-7 rounded-full ring-offset-2 ring-offset-superficie ${
                    valor === cor ? 'ring-2 ring-texto' : ''
                  }`}
                  style={{ backgroundColor: cor }}
                />
              </button>
            ))}
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              role="radio"
              aria-checked={valor === livre && !daPaleta(valor)}
              aria-label="Usar a cor personalizada"
              onClick={() => setValor(livre)}
              className="flex size-11 items-center justify-center rounded-padrao transition-transform hover:scale-110"
            >
              <span
                aria-hidden
                className={`size-7 rounded-full ring-offset-2 ring-offset-superficie ${
                  valor === livre && !daPaleta(valor) ? 'ring-2 ring-texto' : ''
                }`}
                style={{ backgroundColor: livre }}
              />
            </button>

            {/* Mexer no seletor já escolhe a cor: obrigar a mexer e depois clicar no círculo
                faria a pessoa achar que escolheu quando não escolheu. */}
            <input
              type="color"
              aria-label="Escolher outra cor"
              value={livre}
              onChange={(evento) => {
                setLivre(evento.target.value);
                setValor(evento.target.value);
              }}
              className="h-11 w-16 cursor-pointer rounded-padrao border border-borda bg-superficie p-1"
            />

            <span className="text-xs tabular-nums text-texto-suave">
              {valor ? valor.toUpperCase() : 'nenhuma escolhida'}
            </span>
          </div>
        </div>
      )}
    </Campo>
  );
}
