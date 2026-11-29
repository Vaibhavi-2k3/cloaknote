import { describe, expect, it } from 'vitest';
import { rehydrateSensitiveData, scrubSensitiveData } from './piiShield';

describe('piiShield', () => {
  it('redacts emails, phone numbers, API keys, and currency amounts deterministically', () => {
    const raw =
      'Contact priya@acme.io at +1 415-890-3341 regarding key sk-live-94a8f2c1b7e04d9981c3a5e2 and $14,500 budget.';

    const { scrubbedText, matches } = scrubSensitiveData(raw);

    expect(scrubbedText).not.toContain('priya@acme.io');
    expect(scrubbedText).not.toContain('415-890-3341');
    expect(scrubbedText).not.toContain('sk-live-94a8f2c1b7e04d9981c3a5e2');
    expect(scrubbedText).not.toContain('$14,500');

    expect(scrubbedText).toContain('[EMAIL_1]');
    expect(scrubbedText).toContain('[PHONE_1]');
    expect(scrubbedText).toContain('[SECRET_1]');
    expect(scrubbedText).toContain('[AMOUNT_1]');
    expect(matches).toHaveLength(4);

    const restored = rehydrateSensitiveData(
      `Summary for [EMAIL_1]: reserve [AMOUNT_1] and rotate [SECRET_1].`,
      matches,
    );
    expect(restored).toBe(
      'Summary for priya@acme.io: reserve $14,500 and rotate sk-live-94a8f2c1b7e04d9981c3a5e2.',
    );
  });

  it('reuses identical placeholders for repeated values and supports extra on-device entities', () => {
    const raw =
      'Alice Vance met Alice Vance at Meridian Labs. Email alice@meridian.dev or alice@meridian.dev.';
    const { scrubbedText, matches } = scrubSensitiveData(raw, [
      { original: 'Alice Vance', category: 'PERSON_OR_ORG' },
      { original: 'Meridian Labs', category: 'PERSON_OR_ORG' },
    ]);

    expect(scrubbedText).toBe(
      '[ENTITY_1] met [ENTITY_1] at [ENTITY_2]. Email [EMAIL_1] or [EMAIL_1].',
    );
    expect(matches).toHaveLength(3);
  });
});
