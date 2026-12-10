import { describe, expect, it } from 'vitest';
import {
  FEED_ERROR_CODES,
  POST_TARGET_KINDS,
  POST_TARGET_ROLES,
  POST_TYPES,
  feedErrorLabel,
  feedErrorLabels,
  postTargetKindLabels,
  postTargetRoleLabels,
  postTypeLabels,
} from './labels.js';

describe('feed labels (pt-BR)', () => {
  it('labels every post type (M8-D1)', () => {
    expect(POST_TYPES).toEqual(['notice', 'news', 'achievement', 'poll']);
    expect(postTypeLabels).toEqual({
      notice: 'Aviso',
      news: 'Notícia',
      achievement: 'Conquista',
      poll: 'Enquete',
    });
  });

  it('labels every target kind and role (M8-D2)', () => {
    expect(POST_TARGET_KINDS).toEqual(['everyone', 'role', 'group', 'athlete']);
    expect(postTargetKindLabels).toEqual({
      everyone: 'Todos',
      role: 'Papel',
      group: 'Grupo',
      athlete: 'Atleta',
    });

    expect(POST_TARGET_ROLES).toEqual(['coach', 'athlete', 'guardian']);
    expect(postTargetRoleLabels).toEqual({
      coach: 'Treinadores',
      athlete: 'Atletas',
      guardian: 'Responsáveis',
    });
  });

  it.each(FEED_ERROR_CODES)('has a pt-BR error message for %s', (code) => {
    const label = feedErrorLabels[code];
    expect(label).toBeTruthy();
    expect(label).not.toBe(code);
    expect(label).not.toMatch(/_/);
    expect(feedErrorLabel(code)).toBe(label);
  });

  it('includes a pt-BR error message for body_required', () => {
    expect(FEED_ERROR_CODES).toContain('body_required');
    expect(feedErrorLabel('body_required')).toBe('Escreva o texto da publicação.');
  });

  it('falls back to a generic pt-BR message for unknown error codes', () => {
    expect(feedErrorLabel('unknown_code')).toBe(
      'Não foi possível concluir a ação. Tente novamente.',
    );
  });
});
