import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { navItems } from '@/components/app-shell/nav-items';
import { areaOf, recentAreas, recentAreasKey, recordArea } from './recent-areas';

const ANA = 'user-ana';
const BIA = 'user-bia';
const everything = navItems;
const names = (userId: string, items = everything) =>
  recentAreas(userId, items).map(({ label }) => label);
const visit = (userId: string, ...paths: string[]) => {
  for (const path of paths) recordArea(userId, path, everything);
};

beforeEach(() => localStorage.clear());
afterEach(() => vi.restoreAllMocks());

describe('areaOf', () => {
  it.each([
    ['/atletas', '/atletas'],
    ['/atletas/', '/atletas'],
    ['/atletas/0b5e8a9e-1111-4111-8111-111111111111', '/atletas'],
    ['/eventos/0b5e/editar', '/eventos'],
    ['/estoque/itens/42', '/estoque'],
    ['/configuracoes/fundacao', '/configuracoes'],
    // Screens that live in an area under another address.
    ['/atribuicoes/42', '/semana'],
    ['/chamada/42', '/semana'],
    ['/chamada/evento/42/2026-12-24', '/eventos'],
  ])('counts %s as %s', (path, area) => {
    expect(areaOf(path)).toBe(area);
  });

  it.each(['/', '/minha-conta', '/minha-area/42', '/atletas-antigos', '/nada'])(
    'counts %s as no area',
    (path) => {
      expect(areaOf(path)).toBeNull();
    },
  );
});

describe('recent areas', () => {
  it('lists the last visited first, each once', () => {
    visit(ANA, '/atletas', '/treinos', '/mural', '/atletas');
    expect(names(ANA)).toEqual(['Atletas', 'Mural', 'Treinos']);
  });

  it('shows four at most', () => {
    visit(ANA, '/atletas', '/treinos', '/mural', '/eventos', '/estoque', '/semana');
    expect(names(ANA)).toHaveLength(4);
    expect(names(ANA)[0]).toBe('Minha semana');
  });

  it('is empty until two areas were visited: one is not a list', () => {
    expect(names(ANA)).toEqual([]);
    visit(ANA, '/atletas');
    expect(names(ANA)).toEqual([]);
    visit(ANA, '/atletas', '/');
    expect(names(ANA)).toEqual([]);
    visit(ANA, '/treinos');
    expect(names(ANA)).toEqual(['Treinos', 'Atletas']);
  });

  it('leaves out an area the person can no longer open, and an older one takes its place', () => {
    visit(ANA, '/mural', '/atletas', '/treinos', '/eventos', '/usuarios');
    const withoutUsers = everything.filter(({ to }) => to !== '/usuarios');
    expect(names(ANA, withoutUsers)).toEqual(['Eventos', 'Treinos', 'Atletas', 'Mural']);
    const onlyMural = everything.filter(({ to }) => to === '/mural');
    expect(names(ANA, onlyMural)).toEqual([]);
  });

  it('does not record an area that is not in the menu of the person', () => {
    recordArea(ANA, '/usuarios', []);
    expect(localStorage.length).toBe(0);
  });

  it('keeps two people on one device apart', () => {
    visit(ANA, '/atletas', '/treinos');
    visit(BIA, '/mural', '/eventos');
    expect(names(ANA)).toEqual(['Treinos', 'Atletas']);
    expect(names(BIA)).toEqual(['Eventos', 'Mural']);
  });

  it('stores the area of a detail page and nothing that says whose it is', () => {
    const id = '0b5e8a9e-1111-4111-8111-111111111111';
    visit(ANA, `/atletas/${id}`, `/chamada/evento/${id}/2026-12-24`);
    expect(JSON.parse(localStorage.getItem(recentAreasKey(ANA))!)).toEqual([
      '/eventos',
      '/atletas',
    ]);
    expect(JSON.stringify(localStorage)).not.toContain(id);
  });

  it.each(['{', '42', 'null', '{"a":1}', '["/nada",42,null,"/atletas/42"]'])(
    'reads the corrupted value %j as nothing, and records over it',
    (raw) => {
      localStorage.setItem(recentAreasKey(ANA), raw);
      expect(names(ANA)).toEqual([]);
      visit(ANA, '/atletas', '/treinos');
      expect(names(ANA)).toEqual(['Treinos', 'Atletas']);
    },
  );

  it('does without the list when the storage is blocked', () => {
    const refuse = () => {
      throw new DOMException('denied', 'SecurityError');
    };
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(refuse);
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(refuse);
    expect(() => visit(ANA, '/atletas', '/treinos')).not.toThrow();
    expect(names(ANA)).toEqual([]);
  });
});
