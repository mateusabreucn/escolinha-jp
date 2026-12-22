import { describe, expect, it } from 'vitest';
import { loginPathFor, safeInternalPath } from './safe-redirect';

describe('safeInternalPath', () => {
  it.each([
    ['/', '/'],
    ['/usuarios', '/usuarios'],
    ['/atletas/12?aba=dados#topo', '/atletas/12?aba=dados#topo'],
  ])('accepts the internal path %s', (input, expected) => {
    expect(safeInternalPath(input)).toBe(expected);
  });

  it.each([
    ['an absolute URL', 'https://evil.example/x'],
    ['a protocol-relative URL', '//evil.example'],
    ['a backslash host', '/\\evil.example'],
    ['a tab hidden before the second slash', '/\t/evil.example'],
    ['a newline hidden before the second slash', '/\n/evil.example'],
    ['a javascript URL', 'javascript:alert(1)'],
    ['a relative path', 'usuarios'],
    ['an empty string', ''],
    ['the login page itself', '/entrar'],
    ['the expired password screen', '/senha-expirada'],
    ['a public page', '/esqueci-a-senha'],
    ['the public enrollment form', '/inscricao'],
    ['the public enrollment form in upper case with a slash', '/Inscricao/'],
    ['a token page', '/convite#token=abc'],
    ['the login page with a trailing slash', '/entrar/'],
    ['the login page in upper case', '/ENTRAR'],
    ['the login page in mixed case with a trailing slash', '/Entrar/'],
    ['a public page with a trailing slash', '/esqueci-a-senha/'],
    ['a public page in upper case', '/CONVITE'],
    ['the login page behind a dot segment', '/a/../entrar'],
    ['the login page behind an encoded dot segment', '/%2e%2e/entrar'],
    ['a dot segment that leaves the site', '/..//evil.example'],
    ['a current-directory segment before a host', '/.//evil.example/x'],
    ['an encoded dot segment before a host', '/%2e%2e//evil.example'],
  ])('rejects %s', (_label, input) => {
    expect(safeInternalPath(input)).toBeNull();
  });

  it.each(['/..//evil.example', '/.//evil.example/x', '/%2e%2e//evil.example', '/a/..//b'])(
    'never gives a path starting with // for %s',
    (input) => {
      const result = safeInternalPath(input);
      expect(result === null || !result.startsWith('//')).toBe(true);
    },
  );

  it('rejects a missing value', () => {
    expect(safeInternalPath(null)).toBeNull();
    expect(safeInternalPath(undefined)).toBeNull();
  });
});

describe('loginPathFor', () => {
  it('sends the user to /entrar and remembers the requested page', () => {
    expect(loginPathFor({ pathname: '/usuarios', search: '?q=ana', hash: '' })).toBe(
      '/entrar?voltar=%2Fusuarios%3Fq%3Dana',
    );
  });

  it('does not remember the home page', () => {
    expect(loginPathFor({ pathname: '/', search: '', hash: '' })).toBe('/entrar');
  });
});
