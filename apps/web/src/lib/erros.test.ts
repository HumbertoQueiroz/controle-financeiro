import { describe, expect, it } from 'vitest';
import { ApiError } from './api';
import { erroDaFalha, erroDoCampo, erroGeral } from './erros';

describe('erro da API na tela', () => {
  it('mostra a frase do campo no lugar do "Dados inválidos" genérico', () => {
    const falha = new ApiError(400, {
      codigo: 'DADOS_INVALIDOS',
      mensagem: 'Dados inválidos',
      campos: [{ campo: 'nome', mensagem: 'Informe o nome' }],
    });

    expect(erroDaFalha(falha)).toEqual({ mensagem: 'Informe o nome', campo: 'nome' });
  });

  it('usa `erro` e `campo` quando a API manda assim', () => {
    const falha = new ApiError(400, {
      codigo: 'DADOS_INVALIDOS',
      mensagem: 'Dados inválidos',
      erro: 'Conte o que está errado',
      campo: 'mensagem',
    });

    expect(erroDaFalha(falha)).toEqual({ mensagem: 'Conte o que está errado', campo: 'mensagem' });
  });

  it('mantém a mensagem de domínio quando não há campo', () => {
    const falha = new ApiError(403, { codigo: 'PROIBIDO', mensagem: 'Só o dono renomeia' });

    expect(erroDaFalha(falha)).toEqual({ mensagem: 'Só o dono renomeia', campo: undefined });
  });

  it('separa o erro do campo do erro geral', () => {
    const erro = { mensagem: 'E-mail inválido', campo: 'email' };

    expect(erroDoCampo(erro, 'email')).toBe('E-mail inválido');
    expect(erroGeral(erro, 'email')).toBeNull();
    expect(erroGeral(erro, 'nome')).toBe('E-mail inválido');
    expect(erroGeral({ mensagem: 'Sem rede' }, 'email')).toBe('Sem rede');
  });
});
