import { isValidMonth } from '@escolinha/shared';
import { z } from 'zod';

/** Names other modules pass to `queueEmail`. */
export const emailTemplates = [
  'invite',
  'password_reset',
  'document_resubmission',
  'attendance_monthly',
] as const;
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

const count = z.number().int().min(0);

/**
 * What the outbox row holds for `attendance_monthly` (M6-D21): the report of one month, so the
 * worker renders from it alone. Names, groups and day counts only: any other field is dropped by
 * the parse and never rendered. The worker cuts it to `{ month }` once it is done.
 */
export const attendanceMonthlyPayloadSchema = z.object({
  month: z.string().refine(isValidMonth),
  threshold: count,
  minDays: count,
  totals: z.object({
    athletes: count,
    belowThreshold: count,
    present: count,
    absent: count,
    excused: count,
    expectedDays: count,
  }),
  /** In the report's order: below the threshold first, then by name. */
  athletes: z.array(
    z.object({
      fullName: z.string(),
      /** The groups of the month; none for an athlete with individual trainings only. */
      groups: z.array(z.object({ id: z.uuid(), name: z.string() })),
      percentage: count.nullable(),
      present: count,
      expectedDays: count,
      excused: count,
      belowThreshold: z.boolean(),
    }),
  ),
  pendingJustifications: count,
});
export type AttendanceMonthlyPayload = z.infer<typeof attendanceMonthlyPayloadSchema>;

/** The payload each template takes. */
export interface EmailPayloads {
  invite: TokenEmailPayload;
  password_reset: TokenEmailPayload;
  document_resubmission: DocumentResubmissionPayload;
  attendance_monthly: AttendanceMonthlyPayload;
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

type ReportAthlete = AttendanceMonthlyPayload['athletes'][number];

const wholeNumber = new Intl.NumberFormat('pt-BR');
const monthAndYear = new Intl.DateTimeFormat('pt-BR', {
  month: 'long',
  year: 'numeric',
  timeZone: 'UTC',
});

/** `2026-11` as "novembro de 2026". */
const monthName = (month: string) => monthAndYear.format(new Date(`${month}-15T12:00:00Z`));

/** A name typed by a person stays on its own line in the text version. */
const oneLine = (value: string) => value.replace(/\s+/g, ' ').trim();

function figures({ percentage, present, expectedDays, excused }: ReportAthlete): string {
  return [
    `frequência: ${percentage === null ? '—' : `${percentage}%`}`,
    `presenças: ${wholeNumber.format(present)}`,
    `dias esperados: ${wholeNumber.format(expectedDays)}`,
    `faltas justificadas: ${wholeNumber.format(excused)}`,
  ].join(' · ');
}

interface ReportSection {
  title: string;
  lines: string[];
}

/** Every athlete under each of their groups, groups by name; those without a group come last. */
function byGroup(athletes: readonly ReportAthlete[]): ReportSection[] {
  const groups = new Map<string, ReportSection>();
  const without: string[] = [];
  for (const athlete of athletes) {
    const line = `${oneLine(athlete.fullName)}: ${figures(athlete)}`;
    if (athlete.groups.length === 0) without.push(line);
    for (const { id, name } of athlete.groups) {
      const section = groups.get(id) ?? { title: oneLine(name), lines: [] };
      section.lines.push(line);
      groups.set(id, section);
    }
  }
  const sections = [...groups.values()].sort((a, b) => a.title.localeCompare(b.title, 'pt-BR'));
  if (without.length > 0) sections.push({ title: 'Sem grupo', lines: without });
  return sections;
}

const htmlList = (lines: readonly string[]) =>
  `<ul>\n${lines.map((line) => `      <li>${escapeHtml(line)}</li>`).join('\n')}\n    </ul>`;

function renderAttendanceMonthly(payload: unknown, appUrl: string): RenderedEmail {
  const parsed = attendanceMonthlyPayloadSchema.safeParse(payload);
  // The message is stored on the row: it never repeats the payload.
  if (!parsed.success) throw new Error('Invalid payload for template attendance_monthly');
  const { month, threshold, minDays, totals, athletes, pendingJustifications } = parsed.data;
  const name = monthName(month);
  const link = `${appUrl}/frequencia?month=${month}`;

  const greeting = 'Olá,';
  const intro = `Segue o relatório de frequência de ${name}.`;
  const totalLines = (
    [
      ['Atletas', totals.athletes],
      ['Abaixo do limite', totals.belowThreshold],
      ['Presenças', totals.present],
      ['Faltas', totals.absent],
      ['Faltas justificadas', totals.excused],
      ['Dias esperados', totals.expectedDays],
    ] as const
  ).map(([label, value]) => `${label}: ${wholeNumber.format(value)}`);
  const belowTitle = `Abaixo do limite (menos de ${threshold}% de frequência, com pelo menos ${minDays} dias esperados)`;
  const below = athletes
    .filter((athlete) => athlete.belowThreshold)
    .map((athlete) => {
      const groups = athlete.groups.map((group) => oneLine(group.name)).join(', ') || 'sem grupo';
      return `${oneLine(athlete.fullName)} (${groups}): ${figures(athlete)}`;
    });
  const nobodyBelow = 'Nenhum atleta abaixo do limite.';
  const allTitle = 'Todos os atletas, por grupo';
  const sections = byGroup(athletes);
  const noAthletes = 'Nenhum atleta no relatório deste mês.';
  const pending = `Justificativas pendentes: ${wholeNumber.format(pendingJustifications)}`;
  const button = 'Ver o relatório no Hub Institucional';
  const outro =
    'Os números são os do momento deste envio. O relatório no painel mostra a situação atual.';

  const bullets = (lines: readonly string[]) => lines.map((line) => `- ${line}`);
  const text = [
    greeting,
    '',
    intro,
    '',
    'Totais do mês',
    ...totalLines,
    '',
    belowTitle,
    ...(below.length > 0 ? bullets(below) : [nobodyBelow]),
    '',
    allTitle,
    '',
    ...(sections.length > 0
      ? sections.flatMap((section) => [section.title, ...bullets(section.lines), ''])
      : [noAthletes, '']),
    pending,
    '',
    `${button}:`,
    link,
    '',
    outro,
    '',
    'Escolinha JP',
  ].join('\n');

  const groupsHtml =
    sections.length > 0
      ? sections
          .map(
            (section) =>
              `<h3 style="font-size: 15px;">${escapeHtml(section.title)}</h3>\n    ${htmlList(section.lines)}`,
          )
          .join('\n    ')
      : `<p>${noAthletes}</p>`;
  const html = `<!doctype html>
<html lang="pt-BR">
  <body style="font-family: Arial, Helvetica, sans-serif; color: #1f2933; line-height: 1.5;">
    <p>${greeting}</p>
    <p>${escapeHtml(intro)}</p>
    <h2 style="font-size: 17px;">Totais do mês</h2>
    ${htmlList(totalLines)}
    <h2 style="font-size: 17px;">${escapeHtml(belowTitle)}</h2>
    ${below.length > 0 ? htmlList(below) : `<p>${nobodyBelow}</p>`}
    <h2 style="font-size: 17px;">${allTitle}</h2>
    ${groupsHtml}
    <p>${pending}</p>
    <p>
      <a href="${escapeHtml(link)}" style="display: inline-block; padding: 12px 20px; background: #004FA6; color: #ffffff; text-decoration: none; border-radius: 6px;">${button}</a>
    </p>
    <p>Se o botão não funcionar, copie e cole este endereço no navegador:<br>${escapeHtml(link)}</p>
    <p>${outro}</p>
    <p>Escolinha JP</p>
  </body>
</html>
`;
  return { subject: `Frequência de ${name} — Escolinha JP`, text, html };
}

function isTemplate(name: string): name is EmailTemplate {
  return (emailTemplates as readonly string[]).includes(name);
}

/** Renders an email in pt-BR. Throws when the template is unknown or its payload is invalid. */
export function renderEmail(template: string, payload: unknown, appUrl: string): RenderedEmail {
  if (!isTemplate(template)) throw new Error(`Unknown email template: ${template}`);
  if (template === 'document_resubmission') return renderDocumentResubmission(payload, appUrl);
  if (template === 'attendance_monthly') return renderAttendanceMonthly(payload, appUrl);
  return renderTokenEmail(template, payload, appUrl);
}
