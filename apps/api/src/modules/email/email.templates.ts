import { z } from 'zod';

/** Names other modules pass to `queueEmail`. */
export const emailTemplates = ['invite', 'password_reset'] as const;
export type EmailTemplate = (typeof emailTemplates)[number];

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

const copy: Record<EmailTemplate, TokenEmailCopy> = {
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

function isTemplate(name: string): name is EmailTemplate {
  return (emailTemplates as readonly string[]).includes(name);
}

/** Renders an email in pt-BR. Throws when the template is unknown or the payload has no token. */
export function renderEmail(template: string, payload: unknown, appUrl: string): RenderedEmail {
  if (!isTemplate(template)) throw new Error(`Unknown email template: ${template}`);
  const parsed = tokenPayloadSchema.safeParse(payload);
  if (!parsed.success) {
    throw new Error(`Invalid payload for template ${template}: token is required`);
  }
  const { token, recipientName } = parsed.data;
  const text = copy[template];
  // The token is in the fragment so it never reaches Caddy or API access logs (M3-D7).
  const link = `${appUrl}${text.path}#token=${encodeURIComponent(token)}`;
  const greeting = recipientName ? `Olá, ${recipientName},` : 'Olá,';
  return {
    subject: text.subject,
    text: [greeting, '', text.intro, '', link, '', text.outro, '', 'Escolinha JP'].join('\n'),
    html: `<!doctype html>
<html lang="pt-BR">
  <body style="font-family: Arial, Helvetica, sans-serif; color: #1f2933; line-height: 1.5;">
    <p>${escapeHtml(greeting)}</p>
    <p>${escapeHtml(text.intro)}</p>
    <p>
      <a href="${escapeHtml(link)}" style="display: inline-block; padding: 12px 20px; background: #004FA6; color: #ffffff; text-decoration: none; border-radius: 6px;">${escapeHtml(text.button)}</a>
    </p>
    <p>Se o botão não funcionar, copie e cole este endereço no navegador:<br>${escapeHtml(link)}</p>
    <p>${escapeHtml(text.outro)}</p>
    <p>Escolinha JP</p>
  </body>
</html>
`,
  };
}
