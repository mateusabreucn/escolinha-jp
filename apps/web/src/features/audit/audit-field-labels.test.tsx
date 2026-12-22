import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { describe, expect, it } from 'vitest';
import { adminUser, mockSession } from '@/test/api-mocks';
import { server } from '@/test/msw-server';
import { renderRoutes } from '@/test/render-routes';

/** The pt-BR name every audited M7 field must show instead of its raw name (DEV-223, DEV-222 reviews). */
const GROUPS: Record<string, Record<string, string>> = {
  'athlete CBAt data': {
    cbatNumber: 'Nº de registro CBAt',
    cbatInscriptionValidUntil: 'Inscrição CBAt válida até',
    susCardNumber: 'Cartão SUS',
  },
  'participations and travel authorizations': {
    rsvp: 'Resposta de presença',
    origin: 'Origem',
    eventId: 'Evento',
    athleteId: 'Atleta',
    participationId: 'Participação',
    groupIds: 'Grupos',
    athleteIds: 'Atletas',
    addedCount: 'Atletas adicionados',
    skippedCount: 'Atletas ignorados',
    version: 'Versão',
    status: 'Situação',
    reviewNote: 'Observação da análise',
    fileId: 'Arquivo',
  },
  'competition results': {
    disciplineId: 'Prova',
    categoryId: 'Categoria',
    phase: 'Fase',
    heatNumber: 'Bateria',
    lane: 'Raia',
    bib: 'Número de peito',
    position: 'Colocação',
    mark: 'Marca',
    markValue: 'Valor da marca',
    timing: 'Cronometragem',
    wind: 'Vento',
    dqRule: 'Regra da desclassificação',
    qualification: 'Classificação',
    points: 'Pontos',
    attempts: 'Tentativas',
    notes: 'Observações',
    enteredAs: 'Lançado por',
  },
  'personal marks, training mark reviews and item links': {
    date: 'Data',
    context: 'Contexto',
    competitionName: 'Nome da competição',
    level: 'Nível',
    city: 'Cidade',
    state: 'UF',
    itemId: 'Item do treino',
    setNumber: 'Série',
    action: 'Ação',
    originalValue: 'Valor original',
    correctedMark: 'Marca corrigida',
    correctedValue: 'Valor corrigido',
    reason: 'Motivo',
  },
};

function entryWith(id: number, fields: string[]) {
  return {
    id,
    createdAt: '2026-12-09T12:00:00.000Z',
    action: 'role.grant',
    entity: 'user',
    entityId: '22222222-2222-4222-8222-222222222222',
    actor: { userId: 'user-admin', fullName: 'Ana Administradora' },
    ip: null,
    changes: fields.map((field) => ({ field, kind: 'changed', before: null, after: 'x' })),
  };
}

describe('Auditoria: pt-BR names of the M7 fields', () => {
  it.each(Object.entries(GROUPS))('names the fields of %s', async (_group, labels) => {
    mockSession(adminUser);
    server.use(
      http.get('*/api/users', () => HttpResponse.json({ users: [], total: 0 })),
      http.get('*/api/audit-logs', () =>
        HttpResponse.json({ entries: [entryWith(1, Object.keys(labels))], nextCursor: null }),
      ),
    );
    renderRoutes('/auditoria');
    await userEvent.click(await screen.findByRole('button', { name: /Papel concedido/ }));
    const dialog = screen.getByRole('dialog');
    for (const [field, label] of Object.entries(labels)) {
      expect(within(dialog).getAllByRole('rowheader', { name: label }).length).toBeGreaterThan(0);
      // A field whose raw name equals its label is not a leak.
      if (field !== label) expect(within(dialog).queryByText(field)).not.toBeInTheDocument();
    }
  });
});
