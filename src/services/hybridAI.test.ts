import { InferenceMode } from 'firebase/ai';
import { describe, expect, it } from 'vitest';
import { SEED_NOTES } from '../data/seedNotes';
import {
  buildCrossNoteCorpus,
  detectHybridCapabilities,
  mapRoutingPreferenceToInferenceMode,
} from './hybridAI';

describe('hybridAI routing', () => {
  it('maps routing preferences to Firebase AI InferenceMode constants', () => {
    expect(mapRoutingPreferenceToInferenceMode('PREFER_ON_DEVICE', false)).toBe(
      InferenceMode.PREFER_ON_DEVICE,
    );
    expect(mapRoutingPreferenceToInferenceMode('ONLY_ON_DEVICE', false)).toBe(
      InferenceMode.ONLY_ON_DEVICE,
    );
    expect(mapRoutingPreferenceToInferenceMode('PREFER_IN_CLOUD', false)).toBe(
      InferenceMode.PREFER_IN_CLOUD,
    );
    expect(mapRoutingPreferenceToInferenceMode('ONLY_IN_CLOUD', false)).toBe(
      InferenceMode.ONLY_IN_CLOUD,
    );
  });

  it('routes to ONLY_IN_CLOUD when simulateNoNano is active unless ONLY_ON_DEVICE', () => {
    expect(mapRoutingPreferenceToInferenceMode('PREFER_ON_DEVICE', true)).toBe(
      InferenceMode.ONLY_IN_CLOUD,
    );
    expect(() =>
      mapRoutingPreferenceToInferenceMode('ONLY_ON_DEVICE', true),
    ).toThrow(/ONLY_ON_DEVICE/);
  });

  it('probes browser capability cleanly when LanguageModel API is absent', async () => {
    const cap = await detectHybridCapabilities();
    expect(cap.chromePromptApiSupported).toBe(false);
    expect(cap.onDeviceStatus).toBe('no');
  });

  it('builds a labeled cross-note corpus across local and synced notes', () => {
    const corpus = buildCrossNoteCorpus(SEED_NOTES);
    expect(corpus).toContain('Note 1: Payments Webhook Incident');
    expect(corpus).toContain('[LOCAL]');
    expect(corpus).toContain('[SYNCED]');
  });
});
