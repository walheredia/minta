import { describe, expect, it } from 'vitest';
import { quotaMonth } from './import-quota.js';

describe('quotaMonth', () => {
  it('turns the month at midnight in Argentina, not in UTC', () => {
    // 30/11 23:30 in Buenos Aires is already 1/12 in UTC.
    expect(quotaMonth(new Date('2026-12-01T02:30:00Z'))).toEqual({
      start: new Date('2026-11-01T03:00:00Z'),
      resetsOn: '2026-12-01',
    });
    expect(quotaMonth(new Date('2026-12-01T03:00:00Z'))).toEqual({
      start: new Date('2026-12-01T03:00:00Z'),
      resetsOn: '2027-01-01',
    });
  });
});
