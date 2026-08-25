import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { InputDeTelefone } from './campo';

describe('campo de whatsapp', () => {
  const campo = () => screen.getByRole('textbox') as HTMLInputElement;

  it('mascara enquanto se digita', async () => {
    render(<InputDeTelefone aria-label="WhatsApp" />);

    await userEvent.type(campo(), '65996452787');

    expect(campo().value).toBe('(65) 99645-2787');
  });

  it('descarta tudo que não for dígito e remascara', async () => {
    render(<InputDeTelefone aria-label="WhatsApp" />);

    await userEvent.type(campo(), '(65) 99645-2787');

    expect(campo().value).toBe('(65) 99645-2787');
  });

  it('abre o parêntese no DDD e só põe o hífen quando há número depois dele', async () => {
    render(<InputDeTelefone aria-label="WhatsApp" />);

    // Um parêntese fechado antes do DDD terminar, ou um hífen pendurado no fim, faria o campo
    // parecer que já tem mais número do que tem.
    await userEvent.type(campo(), '6');
    expect(campo().value).toBe('(6');

    await userEvent.type(campo(), '5');
    expect(campo().value).toBe('(65');

    await userEvent.type(campo(), '9964');
    expect(campo().value).toBe('(65) 9964');

    await userEvent.type(campo(), '5');
    expect(campo().value).toBe('(65) 9-9645');
  });

  it('para em onze dígitos', async () => {
    render(<InputDeTelefone aria-label="WhatsApp" />);

    await userEvent.type(campo(), '65996452787kjh...jk.kb.545');

    expect(campo().value).toBe('(65) 99645-2787');
  });

  it('descarta o código do país em vez de cortar o número pela frente', async () => {
    render(<InputDeTelefone aria-label="WhatsApp" />);

    // Cortar os onze primeiros dígitos daria 55659964527 — um número que não é o de
    // ninguém e ainda assim passaria pela validação de tamanho.
    await userEvent.click(campo());
    await userEvent.paste('+55 65 99645-2787');

    expect(campo().value).toBe('(65) 99645-2787');
  });

  it('aceita colar no formato cheio da agenda, com pontuação no meio', async () => {
    render(<InputDeTelefone aria-label="WhatsApp" />);

    await userEvent.click(campo());
    await userEvent.paste('+55 (66) 9.9999-9999');

    expect(campo().value).toBe('(66) 99999-9999');
  });

  it('mascara o valor que já vem preenchido', () => {
    render(<InputDeTelefone aria-label="WhatsApp" defaultValue="65996452787" />);

    // O banco guarda dígitos; quem abre a edição precisa ver o número legível.
    expect(campo().value).toBe('(65) 99645-2787');
  });

  it('mantém o cursor depois do dígito digitado, e não no fim do texto', async () => {
    render(<InputDeTelefone aria-label="WhatsApp" defaultValue="65996452787" />);

    // Corrigir um dígito no meio precisa deixar o cursor ali. Reescrever o valor joga o
    // cursor para o fim por padrão, e aí o próximo dígito sai no lugar errado.
    //
    // A posição 3 é o `)` de `(65) …`, logo depois do segundo dígito. O `7` digitado ali
    // entra como terceiro dígito, e o cursor precisa acabar depois dele — na posição 6, já
    // do outro lado do `) ` que a máscara insere no caminho.
    campo().setSelectionRange(3, 3);
    await userEvent.type(campo(), '7', { initialSelectionStart: 3, initialSelectionEnd: 3 });

    expect(campo().value).toBe('(65) 79964-5278');
    expect(campo().selectionStart).toBe(6);
  });

  it('limpa junto com o formulário', async () => {
    render(
      <form>
        <InputDeTelefone aria-label="WhatsApp" name="telefone" />
        <button type="reset">Limpar</button>
      </form>,
    );

    await userEvent.type(campo(), '65996452787');
    await userEvent.click(screen.getByRole('button', { name: 'Limpar' }));

    expect(campo().value).toBe('');
  });
});
