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

  it('fully masks ungrouped currency amounts and unformatted international phones', () => {
    const raw = 'Budget $178000 and $1234.56; call +919876543210 or 9876543210.';
    const result = scrubSensitiveData(raw);
    expect(result.scrubbedText).toBe('Budget [AMOUNT_1] and [AMOUNT_2]; call [PHONE_1] or [PHONE_2].');
    expect(rehydrateSensitiveData(result.scrubbedText, result.matches)).toBe(raw);
  });

  it('avoids collisions with literal placeholders already in the note', () => {
    const raw = 'Literal [EMAIL_1], contact alice@example.com.';
    const result = scrubSensitiveData(raw);
    expect(result.scrubbedText).toBe('Literal [EMAIL_1], contact [EMAIL_2].');
    expect(rehydrateSensitiveData(result.scrubbedText, result.matches)).toBe(raw);
  });

  it('does not let semantic entities corrupt generated tokens or cascade during restoration', () => {
    const raw = 'Email alice@example.com to discuss EMAIL.';
    const result = scrubSensitiveData(raw, [{ original: 'EMAIL' }]);
    expect(result.scrubbedText).toBe('Email [EMAIL_1] to discuss [ENTITY_1].');
    expect(rehydrateSensitiveData(result.scrubbedText, result.matches)).toBe(raw);
    expect(rehydrateSensitiveData('[ENTITY_1]', [
      { token: '[ENTITY_1]', original: '[EMAIL_1]', category: 'PERSON_OR_ORG', source: 'on-device-ai' },
      { token: '[EMAIL_1]', original: 'alice@example.com', category: 'EMAIL', source: 'pattern' },
    ])).toBe('[EMAIL_1]');
  });
});
