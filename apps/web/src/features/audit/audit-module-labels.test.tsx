import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { describe, expect, it } from 'vitest';
import { adminUser, mockSession } from '@/test/api-mocks';
import { server } from '@/test/msw-server';
import { renderRoutes } from '@/test/render-routes';

type Change = { field: string; kind: 'changed'; before: unknown; after: unknown };

function entry(action: string, entity: string, changes: Change[]) {
  return {
    id: 1,
    createdAt: '2026-12-09T12:00:00.000Z',
    action,
    entity,
    entityId: '22222222-2222-4222-8222-222222222222',
    actor: { userId: 'user-admin', fullName: 'Ana Administradora' },
    ip: null,
    changes,
  };
}

const changed = (field: string, before: unknown, after: unknown): Change => ({
  field,
  kind: 'changed',
  before,
  after,
});

/** One audit entry per module; `shown` are the pt-BR texts the report must show, `hidden` the raw ones it must not. */
const ENTRIES = [
  {
    module: 'M3 users',
    row: entry('user.deactivate', 'user', [changed('status', 'active', 'inactive')]),
    name: /Usuário desativado/,
    shown: ['Situação', 'Ativo', 'Inativo'],
    hidden: ['active', 'inactive'],
  },
  {
    module: 'M3 roles',
    row: entry('role.grant', 'user', [changed('role', null, 'management')]),
    name: /Papel concedido/,
    shown: ['Papel', 'Gestão'],
    hidden: ['management'],
  },
  {
    module: 'M4 athletes',
    row: entry('athlete.status_change', 'athlete', [changed('status', 'active', 'on_leave')]),
    name: /Situação do atleta alterada/,
    shown: ['Situação', 'Ativo', 'Afastado'],
    hidden: ['on_leave'],
  },
  {
    module: 'M4 enrollments',
    row: entry('enrollment.update', 'enrollments', [
      changed('guardians.1.relationship', 'mother', 'legal_guardian'),
      changed('athlete.birthDate', '2012-01-01', '2012-01-02'),
    ]),
    name: /Inscrição editada/,
    shown: ['Responsável 2: parentesco', 'Mãe', 'Responsável legal', 'Atleta: data de nascimento'],
    hidden: ['guardians.1.relationship', 'athlete.birthDate', 'legal_guardian'],
  },
  {
    module: 'M5 groups',
    row: entry('group.coach_add', 'group', [
      changed('coachId', null, '33333333-3333-4333-8333-333333333333'),
    ]),
    name: /Treinador\(a\) adicionado\(a\) ao grupo/,
    shown: ['Treinador(a)'],
    hidden: ['coachId'],
  },
  {
    module: 'M5 trainings',
    row: entry('training.update', 'training', [
      changed('mode', 'prescribed', 'pdf'),
      changed('blockCount', 2, 0),
      changed('pdfFileId', null, '44444444-4444-4444-8444-444444444444'),
    ]),
    name: /Treino atualizado/,
    shown: ['Modo', 'Quantidade de blocos', 'Arquivo PDF', 'Montado no sistema', 'PDF'],
    hidden: ['mode', 'blockCount', 'pdfFileId', 'prescribed'],
  },
  {
    module: 'M5 groups, a yes-or-no value',
    row: entry('group.deactivate', 'group', [changed('active', true, false)]),
    name: /Grupo desativado/,
    shown: ['Ativo', 'Sim', 'Não'],
    hidden: ['true', 'false'],
  },
];

describe('Auditoria: pt-BR names and values of one entry per module', () => {
  it.each(ENTRIES)(
    'shows the $module entry in Portuguese',
    async ({ row, name, shown, hidden }) => {
      mockSession(adminUser);
      server.use(
        http.get('*/api/users', () => HttpResponse.json({ users: [], total: 0 })),
        http.get('*/api/audit-logs', () => HttpResponse.json({ entries: [row], nextCursor: null })),
      );
      renderRoutes('/auditoria');
      await userEvent.click(await screen.findByRole('button', { name }));
      const dialog = screen.getByRole('dialog');
      for (const text of shown) {
        expect(within(dialog).getAllByText(text).length).toBeGreaterThan(0);
      }
      for (const text of hidden) expect(within(dialog).queryByText(text)).not.toBeInTheDocument();
    },
  );
});
