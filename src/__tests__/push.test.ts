import { describe, expect, it } from 'vitest';
import { defaultReminderTime, pushSupport } from '../push/push';

const base = { hasSW: true, hasPush: true, hasNotification: true, permission: 'default' as NotificationPermission, ios: false };

describe('pushSupport', () => {
  it('is ok where the Push API exists', () => {
    expect(pushSupport(base)).toBe('ok');
  });
  it('asks iPhone users to add the app to the Home Screen when PushManager is missing', () => {
    expect(pushSupport({ ...base, hasPush: false, hasNotification: false, ios: true })).toBe('install');
  });
  it('is unsupported elsewhere without the Push API', () => {
    expect(pushSupport({ ...base, hasPush: false })).toBe('unsupported');
  });
  it('reports a refused permission', () => {
    expect(pushSupport({ ...base, permission: 'denied' })).toBe('denied');
  });
});

describe('defaultReminderTime', () => {
  it("uses the routine's first time, else 08:00", () => {
    expect(defaultReminderTime(['07:30', '21:00'])).toBe('07:30');
    expect(defaultReminderTime(null)).toBe('08:00');
    expect(defaultReminderTime([])).toBe('08:00');
  });
});
