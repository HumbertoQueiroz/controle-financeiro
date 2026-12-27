import { useState } from 'react';
import { TituloDaSecao } from '@/components/ui/cartao';
import { Cartao } from '@/components/ui/cartao';
import { Switch } from '@/components/ui/switch';
import { cn } from '@/lib/utils';
import {
  ITENS_DO_DASHBOARD,
  usePreferenciasDoDashboard,
} from '@/features/configuracoes/preferencias-do-dashboard';

const ABAS = [{ chave: 'dashboard', rotulo: 'Dashboard' }] as const;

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
