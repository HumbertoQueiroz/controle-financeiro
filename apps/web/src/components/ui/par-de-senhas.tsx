import { useEffect, useId, useRef, useState } from 'react';
import { Input } from './campo';
import { CampoDeSenha } from './campo-de-senha';

/**
 * Senha e confirmação, para o erro de digitação não virar conta inacessível.
 *
 * Uma senha nova é digitada às cegas e usada só na próxima vez que a pessoa entrar. Um
 * caractere trocado só aparece no login seguinte, quando já não há como saber o que foi
 * digitado — e no cadastro por convite não existe nem "esqueci minha senha" para consertar.
 * Repetir é a única forma de o erro aparecer enquanto ele ainda dá para corrigir.
 *
 * O bloqueio usa `setCustomValidity`, e não uma mensagem na tela: assim o próprio navegador
 * recusa o envio, em qualquer formulário que use este componente, sem que cada tela precise
 * lembrar de conferir. Uma checagem por tela é uma tela que um dia esquece.
 */
export function ParDeSenhas({
  rotulo = 'Senha',
  name = 'senha',
  autoFocus,
}: {
  rotulo?: string;
  name?: string;
  autoFocus?: boolean;
}) {
  const id = useId();
  const confirmacao = useRef<HTMLInputElement>(null);
  const [senha, setSenha] = useState('');
  const [repeticao, setRepeticao] = useState('');

  const diferem = repeticao.length > 0 && senha !== repeticao;

  useEffect(() => {
    // A validade é reavaliada a cada tecla dos **dois** campos: corrigir a primeira senha
    // depois de repetir a segunda também precisa liberar o envio.
    confirmacao.current?.setCustomValidity(diferem ? 'As senhas não são iguais' : '');
  }, [diferem]);

  return (
    <div className="flex flex-col gap-4">
      <CampoDeSenha
        rotulo={rotulo}
        name={name}
        required
        autoFocus={autoFocus}
        onChange={(evento) => setSenha(evento.target.value)}
      />

      <div className="flex flex-col gap-1.5">
        <label htmlFor={id} className="text-sm font-medium text-texto">
          Repita a {rotulo.toLowerCase()}
        </label>

        {/* Sem `name`: a confirmação não é enviada. Ela existe para a pessoa conferir, e
            mandá-la ao servidor daria a ele dois campos para comparar sem necessidade. */}
        <Input
          id={id}
          ref={confirmacao}
          type="password"
          autoComplete="new-password"
          required
          aria-invalid={diferem || undefined}
          aria-describedby={diferem ? `${id}-erro` : undefined}
          className={diferem ? 'border-negativo' : undefined}
          onChange={(evento) => setRepeticao(evento.target.value)}
        />

        {diferem && (
          <p id={`${id}-erro`} role="alert" className="text-xs text-negativo">
            As senhas não são iguais.
          </p>
        )}
      </div>
    </div>
  );
}
