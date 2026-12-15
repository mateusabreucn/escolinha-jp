import { describe, expect, it } from 'vitest';
import {
  JUSTIFICATION_ATTACHMENT_MAX_BYTES,
  JUSTIFICATION_ATTACHMENT_TYPES,
  MAX_DECISION_NOTE_LENGTH,
  MONTH_REOPENING_DAYS,
} from './limits.js';

// The API enforces these and the panel shows them: changing one is a product decision (M6-D12,
// M6-D14), so the values are pinned here.
describe('attendance limits', () => {
  it('caps a decision note at 500 characters', () => {
    expect(MAX_DECISION_NOTE_LENGTH).toBe(500);
  });

  it('caps a justification attachment at 10 MB', () => {
    expect(JUSTIFICATION_ATTACHMENT_MAX_BYTES).toBe(10 * 1024 * 1024);
  });

  it('accepts PDF, JPEG and PNG as a justification attachment', () => {
    expect(JUSTIFICATION_ATTACHMENT_TYPES).toEqual(['application/pdf', 'image/jpeg', 'image/png']);
  });

  it('keeps a month reopened for 7 days', () => {
    expect(MONTH_REOPENING_DAYS).toBe(7);
  });
});
