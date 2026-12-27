import { useState } from 'react';
import { TituloDaSecao } from '@/components/ui/cartao';
import { Cartao } from '@/components/ui/cartao';
import { Switch } from '@/components/ui/switch';
import { cn } from '@/lib/utils';
import { MODOS_DO_MES, useModoDoMes } from '@/features/configuracoes/mes-inicial';
import {
  ITENS_DO_DASHBOARD,
  usePreferenciasDoDashboard,
} from '@/features/configuracoes/preferencias-do-dashboard';

const ABAS = [
  { chave: 'dashboard', rotulo: 'Dashboard' },
  { chave: 'datas', rotulo: 'Datas' },
] as const;

/**
 * Preferências do app, em abas.
 *
 * Começa só com o Dashboard; as abas existem desde já para que a próxima preferência tenha
 * lugar sem reorganizar a tela.
 */
export function Configuracoes() {
  const [aba, setAba] = useState<(typeof ABAS)[number]['chave']>('dashboard');

  return (
    <>
      <TituloDaSecao
        titulo="Configurações"
        descricao="Ajuste o app ao seu jeito"
        voltar={{ para: '/app/mais', rotulo: 'Mais' }}
      />

      <div role="tablist" className="flex gap-2 border-b border-borda">
        {ABAS.map((item) => (
          <button
            key={item.chave}
            type="button"
            role="tab"
            aria-selected={aba === item.chave}
            onClick={() => setAba(item.chave)}
            className={cn(
              '-mb-px min-h-11 border-b-2 px-4 text-sm transition-colors',
              aba === item.chave
                ? 'border-destaque font-medium text-texto'
                : 'border-transparent text-texto-suave hover:text-texto',
            )}
          >
            {item.rotulo}
          </button>
        ))}
      </div>

      {aba === 'dashboard' && <AbaDoDashboard />}
      {aba === 'datas' && <AbaDeDatas />}
    </>
  );
}

function AbaDoDashboard() {
  const { visivel, alternar, ultimoLigado } = usePreferenciasDoDashboard();

  const grupos = [
    { chave: 'cards', titulo: 'Cards de saldo' },
    { chave: 'secoes', titulo: 'Seções' },
  ] as const;

  return (
    <div className="flex flex-col gap-6">
      <p className="text-sm text-texto-suave">
        Escolha o que aparece no Dashboard. Tudo começa ligado, e pelo menos um item fica sempre
        ligado. A escolha vale para este aparelho.
      </p>

      {grupos.map((grupo) => (
        <section key={grupo.chave} className="flex flex-col gap-3">
          <h2 className="text-base font-semibold text-texto">{grupo.titulo}</h2>
          <Cartao className="flex flex-col divide-y divide-borda">
            {ITENS_DO_DASHBOARD.filter((item) => item.grupo === grupo.chave).map((item) => (
              <Switch
                key={item.chave}
                className="p-4"
                rotulo={item.rotulo}
                auxilio={
                  ultimoLigado(item.chave)
                    ? `${item.explicacao} É o último ligado: ligue outro para poder desligar este.`
                    : item.explicacao
                }
                ligado={visivel(item.chave)}
                aoAlternar={(ligar) => alternar(item.chave, ligar)}
              />
            ))}
          </Cartao>
        </section>
      ))}
    </div>
  );
}

function AbaDeDatas() {
  const [modo, definir] = useModoDoMes();

  return (
    <div className="flex flex-col gap-4">
      <p className="text-sm text-texto-suave">
        Em que mês as telas abrem. As setas continuam levando a qualquer mês; isto só muda o ponto
        de partida. A escolha vale para este aparelho.
      </p>

      <div role="radiogroup" aria-label="Mês em que as telas abrem" className="flex flex-col gap-2">
        {MODOS_DO_MES.map((opcao) => {
          const escolhida = modo === opcao.valor;
          return (
            <button
              key={opcao.valor}
              type="button"
              role="radio"
              aria-checked={escolhida}
              onClick={() => definir(opcao.valor)}
              className={cn(
                'flex min-h-11 items-start gap-3 rounded-padrao border p-4 text-left transition-colors',
                escolhida
                  ? 'border-destaque bg-destaque-suave'
                  : 'border-borda bg-superficie hover:bg-superficie-2',
              )}
            >
              <span
                aria-hidden
                className={cn(
                  'mt-0.5 flex size-5 shrink-0 items-center justify-center rounded-full border-2',
                  escolhida ? 'border-destaque' : 'border-borda',
                )}
              >
                {escolhida && <span className="size-2.5 rounded-full bg-destaque" />}
              </span>
              <span className="flex flex-col gap-1">
                <span className="text-sm font-medium text-texto">{opcao.rotulo}</span>
                <span className="text-xs text-texto-suave">{opcao.explicacao}</span>
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
}
