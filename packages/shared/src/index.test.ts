import { describe, expect, it } from 'vitest';
import * as shared from './index.js';
import type { Actor, DerivedRole, StoredRole } from './index.js';

describe('@escolinha/shared permissions exports', () => {
  it('exports can, definePolicy and the role lists', () => {
    expect(typeof shared.can).toBe('function');
    expect(typeof shared.definePolicy).toBe('function');
    expect(shared.STORED_ROLES).toEqual(['admin', 'management', 'coach']);
    expect(shared.DERIVED_ROLES).toEqual(['athlete', 'guardian']);
  });

  it('exports the justification submit outcome, so the API never re-derives it (M6-D14)', () => {
    const admin: Actor = {
      userId: 'u',
      personId: 'p',
      roles: ['admin'],
      derived: { athleteIds: [], guardianOfAthleteIds: [] },
    };
    expect(shared.justificationSubmitOutcome(admin, { athleteId: 'a' })).toBe('accepted');
  });

  it('exports the password policy, so the API and the panel apply one rule', () => {
    expect(shared.PASSWORD_MIN_LENGTH).toBe(8);
    expect(shared.PASSWORD_MAX_LENGTH).toBe(128);
    expect(shared.passwordRequirements('Senha-Forte1')).toEqual({
      length: true,
      uppercase: true,
      lowercase: true,
      digit: true,
      special: true,
    });
    expect(shared.passwordProblem('Senha-Forte1')).toBeNull();
    expect(shared.passwordMatchesEmail('a@b.org', 'A@B.org')).toBe(true);
    expect(shared.newPasswordSchema.safeParse('Senha-Forte1').success).toBe(true);
  });

  it('exports the Actor, StoredRole and DerivedRole types', () => {
    const stored: StoredRole = 'coach';
    const derived: DerivedRole = 'guardian';
    const actor: Actor = {
      userId: 'user-1',
      personId: 'person-1',
      roles: [stored],
      derived: { athleteIds: [], guardianOfAthleteIds: [] },
    };
    expect(shared.can(actor, 'users.list')).toBe(false);
    expect(derived).toBe('guardian');
  });

  it('exports the M4 rules, so the API and the panel agree', () => {
    expect(shared.ageInYear('2012-12-31', 2026)).toBe(14);
    expect(shared.categoryFor('2012-12-31', [], 2026)).toBeNull();
    expect(shared.isMinorOn('2008-05-20', '2026-05-20')).toBe(false);
    expect(shared.formatProtocol(2026, 43)).toBe('INS-2026-0043');
    expect(shared.formatRegistration(1)).toBe('#001');
    expect(typeof shared.enrollmentFormSchema.safeParse).toBe('function');
    expect(typeof shared.createEnrollmentFormSchema).toBe('function');
    expect(shared.enrollmentStatusLabels.pending).toBe('Pendente');
    expect(shared.GUARDIAN_RELATIONSHIPS).toContain('legal_guardian');
  });

  it('exports the M6 attendance rules, so the API, the panel and the email agree', () => {
    expect(shared.effectiveStatus({ status: 'present' }, [], '2026-12-04')).toBe('present');
    expect(shared.dailyFrequency([{ countedStatus: 'absent', removedAt: null }])).toBe('absent');
    expect(shared.monthlySummary(['present']).percentage).toBe(100);
    expect(shared.isBelowThreshold(shared.monthlySummary(['absent']), 60, 1)).toBe(true);
    expect(shared.monthCloseAt('2026-11').toISOString()).toBe('2026-12-06T03:00:00.000Z');
    expect(shared.isMonthOpen('2026-11', new Date('2026-12-01T12:00:00Z'), null)).toBe(true);
    expect(
      shared.justificationPeriodErrors('2026-12-04', '2026-12-04', '2026-12-04', ['2026-12']),
    ).toEqual([]);
    expect(shared.attendanceMarksBodySchema.safeParse({ records: [] }).success).toBe(false);
    expect(shared.attendanceStatusLabel(null)).toBe('Sem marcação');
    expect(shared.localDay(new Date('2026-12-06T02:59:59Z'))).toBe('2026-12-05');
  });

  it('exports the M8 feed rules, so the API and the panel share one implementation', () => {
    expect(typeof shared.postReaches).toBe('function');
    expect(typeof shared.coachTargetsAllowed).toBe('function');
    expect(typeof shared.canVote).toBe('function');
    expect(typeof shared.pollIsOpen).toBe('function');
    expect(typeof shared.pinnedOrder).toBe('function');
    expect(typeof shared.postCreateSchema.safeParse).toBe('function');
    expect(typeof shared.postUpdateSchema.safeParse).toBe('function');
    expect(typeof shared.postCommentBodySchema.safeParse).toBe('function');
    expect(typeof shared.pollVoteBodySchema.safeParse).toBe('function');
    expect(shared.postTypeLabels.poll).toBe('Enquete');
  });

  it('exports the M8 inventory rules, so the API and the panel share one implementation', () => {
    expect(typeof shared.movementAllowed).toBe('function');
    expect(typeof shared.movementDelta).toBe('function');
    expect(typeof shared.isValidMovementDelta).toBe('function');
    expect(typeof shared.loanOutstanding).toBe('function');
    expect(typeof shared.canReturn).toBe('function');
    expect(typeof shared.canMarkLost).toBe('function');
    expect(typeof shared.loanClosed).toBe('function');
    expect(typeof shared.isLowStock).toBe('function');
    expect(typeof shared.inventoryItemCreateSchema.safeParse).toBe('function');
    expect(typeof shared.stockMovementBodySchema.safeParse).toBe('function');
    expect(typeof shared.createLoanCreateBodySchema).toBe('function');
    expect(typeof shared.loanCreateBodySchema.safeParse).toBe('function');
    expect(shared.stockMovementKindLabels.in).toBe('Entrada');
  });
});
