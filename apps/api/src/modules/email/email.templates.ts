import { z } from 'zod';

/** Names other modules pass to `queueEmail`. */
export const emailTemplates = ['invite', 'password_reset', 'document_resubmission'] as const;
export type EmailTemplate = (typeof emailTemplates)[number];

/** The templates whose link carries a single-use token. */
type TokenTemplate = 'invite' | 'password_reset';

/**
 * What the outbox row holds for `invite` and `password_reset`. The link is built from `token` when
 * the email is sent, and the worker removes `token` once the email is delivered, suppressed or
 * has failed for good (M3-D12).
 */
export const tokenPayloadSchema = z.object({
  token: z.string().min(1),
  recipientName: z.string().min(1).optional(),
});
export type TokenEmailPayload = z.infer<typeof tokenPayloadSchema>;

/**
 * What the outbox row holds for `document_resubmission` (M4-D20): the type's name and the athlete
 * whose folder the link opens. Never the file or the reviewer's note: any other field is dropped
 * by the parse and never rendered.
 */
export const documentResubmissionPayloadSchema = z.object({
  documentTypeName: z.string().min(1),
  athleteId: z.uuid(),
  recipientName: z.string().min(1).optional(),
});
export type DocumentResubmissionPayload = z.infer<typeof documentResubmissionPayloadSchema>;

/** The payload each template takes. */
export interface EmailPayloads {
  invite: TokenEmailPayload;
  password_reset: TokenEmailPayload;
  document_resubmission: DocumentResubmissionPayload;
}

export interface RenderedEmail {
  subject: string;
  html: string;
  text: string;
}

function escapeHtml(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

interface TokenEmailCopy {
  subject: string;
  /** Path of the panel page that reads the token from the URL fragment (M3-D7). */
  path: string;
  intro: string;
  button: string;
  outro: string;
}

const tokenCopy: Record<TokenTemplate, TokenEmailCopy> = {
  invite: {
    subject: 'Você foi convidado para o Hub Institucional da Escolinha JP',
    path: '/convite',
    intro:
      'Você foi convidado para acessar o Hub Institucional da Escolinha JP. Use o link abaixo para criar sua senha e entrar.',
    button: 'Criar minha senha',
    outro: 'Se você não esperava este convite, pode ignorar esta mensagem.',
  },
  password_reset: {
    subject: 'Redefinição de senha da Escolinha JP',
    path: '/redefinir-senha',
    intro:
      'Recebemos um pedido para redefinir a senha da sua conta na Escolinha JP. Use o link abaixo para escolher uma nova senha.',
    button: 'Redefinir minha senha',
    outro: 'Se você não fez este pedido, pode ignorar esta mensagem: sua senha continua a mesma.',
  },
};

interface EmailBody {
  subject: string;
  recipientName: string | undefined;
  intro: string;
  link: string;
  button: string;
  outro: string;
}

/** The one layout every email uses: greeting, intro, a button with the link, the link as text. */
function layout({ subject, recipientName, intro, link, button, outro }: EmailBody): RenderedEmail {
  const greeting = recipientName ? `Olá, ${recipientName},` : 'Olá,';
  return {
    subject,
    text: [greeting, '', intro, '', link, '', outro, '', 'Escolinha JP'].join('\n'),
    html: `<!doctype html>
<html lang="pt-BR">
  <body style="font-family: Arial, Helvetica, sans-serif; color: #1f2933; line-height: 1.5;">
    <p>${escapeHtml(greeting)}</p>
    <p>${escapeHtml(intro)}</p>
    <p>
      <a href="${escapeHtml(link)}" style="display: inline-block; padding: 12px 20px; background: #004FA6; color: #ffffff; text-decoration: none; border-radius: 6px;">${escapeHtml(button)}</a>
    </p>
    <p>Se o botão não funcionar, copie e cole este endereço no navegador:<br>${escapeHtml(link)}</p>
    <p>${escapeHtml(outro)}</p>
    <p>Escolinha JP</p>
  </body>
</html>
`,
  };
}

function renderTokenEmail(
  template: TokenTemplate,
  payload: unknown,
  appUrl: string,
): RenderedEmail {
  const parsed = tokenPayloadSchema.safeParse(payload);
  if (!parsed.success) {
    throw new Error(`Invalid payload for template ${template}: token is required`);
  }
  const { token, recipientName } = parsed.data;
  const copy = tokenCopy[template];
  return layout({
    subject: copy.subject,
    recipientName,
    intro: copy.intro,
    // The token is in the fragment so it never reaches Caddy or API access logs (M3-D7).
    link: `${appUrl}${copy.path}#token=${encodeURIComponent(token)}`,
    button: copy.button,
    outro: copy.outro,
  });
}

function renderDocumentResubmission(payload: unknown, appUrl: string): RenderedEmail {
  const parsed = documentResubmissionPayloadSchema.safeParse(payload);
  if (!parsed.success) {
    throw new Error(
      'Invalid payload for template document_resubmission: documentTypeName and athleteId are required',
    );
  }
  const { documentTypeName, athleteId, recipientName } = parsed.data;
  return layout({
    subject: 'Envie novamente um documento na Escolinha JP',
    recipientName,
    intro: `A equipe da Escolinha JP pediu o reenvio do documento "${documentTypeName}". Entre no Hub Institucional para ver o motivo e enviar uma nova versão.`,
    // The athlete's area in the panel; the folder there needs a login, like any other page.
    link: `${appUrl}/minha-area/${athleteId}?aba=documentos`,
    button: 'Ver documentos',
    outro: 'Se você tiver dúvidas, fale com a equipe da Escolinha JP.',
  });
}

function isTemplate(name: string): name is EmailTemplate {
  return (emailTemplates as readonly string[]).includes(name);
}

/** Renders an email in pt-BR. Throws when the template is unknown or its payload is invalid. */
export function renderEmail(template: string, payload: unknown, appUrl: string): RenderedEmail {
  if (!isTemplate(template)) throw new Error(`Unknown email template: ${template}`);
  if (template === 'document_resubmission') return renderDocumentResubmission(payload, appUrl);
  return renderTokenEmail(template, payload, appUrl);
}
