import { describe, expect, it } from 'vitest';
import {
  DOCUMENT_FOLDER_STATUSES,
  documentExpiry,
  documentFolderStatus,
  documentFolderStatusLabels,
  documentTypeApplies,
} from './folder.js';

describe('DOCUMENT_FOLDER_STATUSES', () => {
  it('adds missing and expired to the stored statuses', () => {
    expect(DOCUMENT_FOLDER_STATUSES).toEqual([
      'missing',
      'pending',
      'approved',
      'expired',
      'resubmit_requested',
    ]);
  });

  it('has a pt-BR label for every status', () => {
    expect(documentFolderStatusLabels).toEqual({
      missing: 'Não enviado',
      pending: 'Aguardando análise',
      approved: 'Aprovado',
      expired: 'Vencido',
      resubmit_requested: 'Reenvio solicitado',
    });
  });
});

describe('documentFolderStatus', () => {
  const today = '2026-11-25';

  it('is missing when no version was sent', () => {
    expect(documentFolderStatus(null, today)).toBe('missing');
  });

  it('keeps the stored status of the latest version', () => {
    expect(documentFolderStatus({ status: 'pending', expiresAt: null }, today)).toBe('pending');
    expect(documentFolderStatus({ status: 'resubmit_requested', expiresAt: null }, today)).toBe(
      'resubmit_requested',
    );
    expect(documentFolderStatus({ status: 'approved', expiresAt: null }, today)).toBe('approved');
  });

  it('is expired only when an approved version expires before today', () => {
    expect(documentFolderStatus({ status: 'approved', expiresAt: '2026-11-24' }, today)).toBe(
      'expired',
    );
    expect(documentFolderStatus({ status: 'approved', expiresAt: today }, today)).toBe('approved');
    expect(documentFolderStatus({ status: 'approved', expiresAt: '2027-01-01' }, today)).toBe(
      'approved',
    );
  });
});

describe('documentExpiry', () => {
  it('is null when the type never expires', () => {
    expect(documentExpiry('2026-11-25', null)).toBeNull();
  });

  it('adds the validity in months to the approval day', () => {
    expect(documentExpiry('2026-11-25', 12)).toBe('2027-11-25');
    expect(documentExpiry('2026-11-25', 2)).toBe('2027-01-25');
    expect(documentExpiry('2026-01-15', 1)).toBe('2026-02-15');
  });

  it('moves to the last day of a shorter month', () => {
    expect(documentExpiry('2026-01-31', 1)).toBe('2026-02-28');
    expect(documentExpiry('2027-12-31', 2)).toBe('2028-02-29');
    expect(documentExpiry('2028-02-29', 12)).toBe('2029-02-28');
  });

  it('refuses a day that is not YYYY-MM-DD', () => {
    expect(() => documentExpiry('25/11/2026', 1)).toThrow();
    expect(() => documentExpiry('2026-02-30', 1)).toThrow();
  });
});

describe('documentTypeApplies', () => {
  it('shows active types, minors-only ones only to a minor', () => {
    expect(documentTypeApplies({ active: true, minorsOnly: false }, false)).toBe(true);
    expect(documentTypeApplies({ active: true, minorsOnly: true }, true)).toBe(true);
    expect(documentTypeApplies({ active: true, minorsOnly: true }, false)).toBe(false);
    expect(documentTypeApplies({ active: false, minorsOnly: false }, true)).toBe(false);
  });
});
