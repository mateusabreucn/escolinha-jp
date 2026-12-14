import { z } from 'zod';

/** The longest link the site stores (M9-D14); matches the `varchar(500)` columns. */
export const SITE_URL_MAX_LENGTH = 500;

const WHITESPACE_OR_BACKSLASH = /[\s\\]/;

function hasControlCharacter(value: string): boolean {
  for (let index = 0; index < value.length; index += 1) {
    const code = value.charCodeAt(index);
    if (code <= 0x1f || code === 0x7f) return true;
  }
  return false;
}
const HTTPS_AUTHORITY = /^https:\/\/([^/?#]*)/i;

/**
 * The one link rule of the public site (M9-D14), used by races, partners, the Instagram URL and the
 * map link: scheme `https`, a host, up to 500 characters, no credentials, no whitespace, control
 * characters or backslashes. Anything else is refused, never rewritten.
 */
export function isSiteHttpsUrl(value: string): boolean {
  if (value.length === 0 || value.length > SITE_URL_MAX_LENGTH) return false;
  if (WHITESPACE_OR_BACKSLASH.test(value) || hasControlCharacter(value)) return false;
  const authority = HTTPS_AUTHORITY.exec(value)?.[1];
  // `https:///path` and `https://user@host` would parse into something else: refuse them outright.
  if (authority === undefined || authority === '' || authority.includes('@')) return false;
  try {
    const url = new URL(value);
    return (
      url.protocol === 'https:' && url.hostname !== '' && url.username === '' && url.password === ''
    );
  } catch {
    return false;
  }
}

export const SITE_URL_MESSAGE = 'Informe um link que comece com https:// (até 500 caracteres).';

export const siteHttpsUrlSchema = z.string().refine(isSiteHttpsUrl, SITE_URL_MESSAGE);
