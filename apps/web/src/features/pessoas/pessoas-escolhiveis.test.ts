import { describe, expect, it } from 'vitest';
import type { Pessoa } from '@controle/shared';
import { pessoasEscolhiveis } from './pessoas-escolhiveis';

const EU = '00000000-0000-4000-8000-000000000001';
const MEMBRO = '00000000-0000-4000-8000-000000000002';

function pessoa(id: string, usuarioId: string | null, editavel: boolean): Pessoa {
  return { id, nome: id, email: null, telefone: null, cor: null, usuarioId, editavel };
}

describe('pessoasEscolhiveis', () => {
  const minha = pessoa('minha', EU, false);
  const membro = pessoa('membro', MEMBRO, false);
  const semConta = pessoa('sem-conta', null, true);

  it('mantém o membro da casa, mesmo com a ficha não editável', () => {
    expect(pessoasEscolhiveis([minha, membro, semConta], EU)).toEqual([membro, semConta]);
  });

  it('tira só a minha ficha', () => {
    expect(pessoasEscolhiveis([minha], EU)).toEqual([]);
  });

  it('sem lista devolve vazio', () => {
    expect(pessoasEscolhiveis(undefined, EU)).toEqual([]);
  });
});
