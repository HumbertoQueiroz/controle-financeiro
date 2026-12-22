import { ErroDeDominio } from './erros.js';

/**
 * Envio de e-mail transacional (confirmação de conta e redefinição de senha).
 *
 * Em produção vai pelo Resend, pela API HTTP: um `fetch`, sem SDK, que traria dependência
 * para uma chamada só. Fora de produção, sem `RESEND_API_KEY`, o e-mail não sai: fica
 * guardado na caixa em memória (os testes leem o link dela) e o link vai para o log, para
 * quem roda o projeto local conseguir confirmar a conta sem configurar nada.
 *
 * O texto nunca leva dado financeiro, só o nome e o link: e-mail é o canal menos
 * protegido do sistema, e o que chega lá pode ser lido por quem tiver a caixa de entrada.
 */
export interface Mensagem {
  para: string;
  assunto: string;
  texto: string;
  html: string;
}

export interface ConfiguracaoDeEmail {
  chave?: string;
  remetente: string;
  /** Em produção, faltar a chave é erro de configuração; fora dela, cai na caixa. */
  producao: boolean;
}

/** Os e-mails que não saíram, do mais antigo para o mais novo. Só fora de produção. */
export const caixaDeSaida: Mensagem[] = [];

export class ErroDeEnvio extends ErroDeDominio {
  constructor() {
    super(
      'Não foi possível enviar o e-mail agora. Tente de novo em alguns minutos.',
      503,
      'EMAIL_INDISPONIVEL',
    );
  }
}

export async function enviarEmail(
  configuracao: ConfiguracaoDeEmail,
  mensagem: Mensagem,
  log: {
    info: (dados: object, texto: string) => void;
    error: (dados: object, texto: string) => void;
  },
): Promise<void> {
  if (!configuracao.chave) {
    if (configuracao.producao) {
      log.error({}, 'RESEND_API_KEY ausente: e-mail não enviado');
      throw new ErroDeEnvio();
    }

    caixaDeSaida.push(mensagem);
    // O endereço não vai para o log: só o assunto e o link, que é o que se precisa local.
    log.info(
      { assunto: mensagem.assunto },
      `e-mail não enviado (sem RESEND_API_KEY): ${mensagem.texto}`,
    );
    return;
  }

  let resposta: Response;

  try {
    resposta = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${configuracao.chave}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        from: configuracao.remetente,
        to: [mensagem.para],
        subject: mensagem.assunto,
        text: mensagem.texto,
        html: mensagem.html,
      }),
      signal: AbortSignal.timeout(10_000),
    });
  } catch (erro) {
    log.error({ err: erro }, 'falha de rede ao enviar e-mail pelo Resend');
    throw new ErroDeEnvio();
  }

  if (!resposta.ok) {
    // O corpo do erro do Resend diz o motivo (domínio não verificado, chave inválida) e
    // não traz dado do usuário: vai inteiro para o log.
    log.error({ status: resposta.status, corpo: await resposta.text() }, 'Resend recusou o e-mail');
    throw new ErroDeEnvio();
  }
}

function escaparHtml(texto: string): string {
  return texto
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
}

/**
 * Corpo padrão: saudação, uma frase, o botão e o aviso de quem não pediu.
 *
 * O nome vem do cadastro, escrito pela própria pessoa, e por isso é escapado: um nome com
 * `<a href=...>` não pode virar link dentro de um e-mail que leva a marca do Peculium.
 */
export function montarMensagem(dados: {
  para: string;
  nome: string;
  assunto: string;
  frase: string;
  rotuloDoBotao: string;
  link: string;
  validade: string;
  rodape: string;
}): Mensagem {
  const nome = dados.nome.trim().split(/\s+/)[0] ?? '';
  const saudacao = nome ? `Olá, ${nome}!` : 'Olá!';

  const texto = [
    saudacao,
    '',
    dados.frase,
    '',
    `${dados.rotuloDoBotao}: ${dados.link}`,
    '',
    `O link vale por ${dados.validade} e só pode ser usado uma vez.`,
    dados.rodape,
    '',
    'Peculium',
  ].join('\n');

  const html = `<!doctype html>
<html lang="pt-BR">
  <body style="margin:0;padding:24px;background:#f4f4f5;font-family:Segoe UI,Arial,sans-serif;color:#18181b">
    <div style="max-width:480px;margin:0 auto;background:#ffffff;border-radius:12px;padding:32px">
      <p style="margin:0 0 24px;font-size:18px;font-weight:700;color:#4338ca">Peculium</p>
      <p style="margin:0 0 12px;font-size:16px">${escaparHtml(saudacao)}</p>
      <p style="margin:0 0 24px;font-size:15px;line-height:1.5">${escaparHtml(dados.frase)}</p>
      <a href="${escaparHtml(dados.link)}"
         style="display:inline-block;padding:12px 20px;border-radius:8px;background:#4338ca;color:#ffffff;text-decoration:none;font-weight:600">
        ${escaparHtml(dados.rotuloDoBotao)}
      </a>
      <p style="margin:24px 0 0;font-size:13px;line-height:1.5;color:#52525b">
        O link vale por ${escaparHtml(dados.validade)} e só pode ser usado uma vez.
        ${escaparHtml(dados.rodape)}
      </p>
      <p style="margin:16px 0 0;font-size:12px;color:#a1a1aa;word-break:break-all">
        Se o botão não abrir, copie este endereço no navegador: ${escaparHtml(dados.link)}
      </p>
    </div>
  </body>
</html>`;

  // O prefixo separa estes e-mails dos de outros projetos que saem do mesmo domínio de
  // envio (mail.devhumbertoqueiroz.com.br), na caixa de entrada e nos filtros.
  return { para: dados.para, assunto: `[Peculium] ${dados.assunto}`, texto, html };
}
