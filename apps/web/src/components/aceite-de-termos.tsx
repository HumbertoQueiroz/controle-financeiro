import { Link } from 'react-router-dom';

/**
 * Caixas de aceite dos documentos legais.
 *
 * **Nunca pré-marcadas** — consentimento pré-marcado não é consentimento, e é o erro que
 * mais aparece em autuação de LGPD. Os links abrem em nova aba para a pessoa ler sem
 * perder o que já preencheu.
 *
 * A linha inteira é o alvo de toque, com os 44px de altura mínima do projeto: a caixinha
 * sozinha é pequena demais para o polegar.
 */
export function AceiteDeTermos() {
  return (
    <div className="flex flex-col gap-2">
      <label className="flex min-h-11 cursor-pointer items-center gap-3 rounded-padrao px-1 py-2 text-sm text-texto transition-colors hover:bg-superficie-2">
        <input type="checkbox" name="aceitaTermos" required className="h-5 w-5 shrink-0" />
        <span>
          Li e aceito os{' '}
          <Link
            to="/termos"
            target="_blank"
            className="text-destaque underline transition-opacity hover:opacity-80"
          >
            Termos de Uso
          </Link>
        </span>
      </label>

      <label className="flex min-h-11 cursor-pointer items-center gap-3 rounded-padrao px-1 py-2 text-sm text-texto transition-colors hover:bg-superficie-2">
        <input type="checkbox" name="aceitaPrivacidade" required className="h-5 w-5 shrink-0" />
        <span>
          Li e aceito a{' '}
          <Link
            to="/privacidade"
            target="_blank"
            className="text-destaque underline transition-opacity hover:opacity-80"
          >
            Política de Privacidade
          </Link>
        </span>
      </label>
    </div>
  );
}
