import type { SitePartnerKind } from '@escolinha/shared';

const SAO_PAULO_TZ = 'America/Sao_Paulo';

export const PARTNER_KIND_LABELS: Record<SitePartnerKind, string> = {
  realization: 'Realização',
  sponsor: 'Patrocinadores',
  partner: 'Parceiros',
  supervision: 'Supervisão',
  timing: 'Cronometragem',
  insurance: 'Seguro',
};

export const POST_TYPE_LABELS: Record<'notice' | 'news' | 'achievement', string> = {
  notice: 'Aviso',
  news: 'Notícia',
  achievement: 'Conquista',
};

function parseCalendarDay(isoDay: string): Date {
  // Noon UTC keeps the calendar day invariant when formatted in America/Sao_Paulo (-03:00).
  return new Date(`${isoDay}T12:00:00Z`);
}

/** "5 de abril"; the first of the month reads "1º de maio". */
export function formatDayMonth(isoDay: string): string {
  return new Intl.DateTimeFormat('pt-BR', {
    day: 'numeric',
    month: 'long',
    timeZone: SAO_PAULO_TZ,
  })
    .format(parseCalendarDay(isoDay))
    .replace(/^1 /, '1º ');
}

export function formatFullDate(isoDay: string): string {
  return new Intl.DateTimeFormat('pt-BR', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    timeZone: SAO_PAULO_TZ,
  }).format(parseCalendarDay(isoDay));
}

export function formatEventPeriod(firstDay: string, lastDay: string): string {
  if (firstDay === lastDay) return formatFullDate(firstDay);
  const start = new Intl.DateTimeFormat('pt-BR', {
    day: '2-digit',
    month: '2-digit',
    timeZone: SAO_PAULO_TZ,
  }).format(parseCalendarDay(firstDay));
  return `${start} a ${formatFullDate(lastDay)}`;
}

export function formatPhoneHref(phone: string): string | null {
  const digits = phone.replace(/\D/g, '');
  if (digits.length < 10) return null;
  const withCountry = digits.startsWith('55') ? digits : `55${digits}`;
  return `tel:+${withCountry}`;
}

export function formatWhatsappHref(whatsapp: string): string | null {
  const digits = whatsapp.replace(/\D/g, '');
  if (digits.length < 10) return null;
  const withCountry = digits.startsWith('55') ? digits : `55${digits}`;
  return `https://wa.me/${withCountry}`;
}

export function buildMapEmbedUrl(address: string): string {
  return `https://maps.google.com/maps?q=${encodeURIComponent(address)}&output=embed`;
}

export function isSafeExternalUrl(url: string | null | undefined): url is string {
  if (!url) return false;
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'https:';
  } catch {
    return false;
  }
}
