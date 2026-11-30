import { getGenerativeModel, InferenceMode, InferenceSource } from 'firebase/ai';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SEED_NOTES } from '../data/seedNotes';
import {
  buildCrossNoteCorpus,
  detectHybridCapabilities,
  executeHybridAI,
  mapRoutingPreferenceToInferenceMode,
  type HybridRunRequest,
} from './hybridAI';

vi.mock('firebase/ai', async (importOriginal) => ({
  ...await importOriginal<typeof import('firebase/ai')>(),
  getGenerativeModel: vi.fn(),
}));
vi.mock('./firebaseApp', () => ({ getFirebaseBundle: () => ({ ai: {} }) }));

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
    const corpus = buildCrossNoteCorpus([SEED_NOTES[0], { ...SEED_NOTES[1], vault: 'synced' }]);
    expect(corpus).toContain('Note 1: Payments Webhook Incident');
    expect(corpus).toContain('[LOCAL]');
    expect(corpus).toContain('[SYNCED]');
  });
});

describe('privacy-safe inference requests', () => {
  const generate = vi.fn();
  const request: HybridRunRequest = {
    action: 'ask-note', noteTitle: 'Owner bob@example.com',
    noteContent: 'Contact alice@example.com. Budget $178000.',
    userQuestion: 'Should carol@example.com approve?',
    routingMode: 'PREFER_ON_DEVICE', cloudModelName: 'test-cloud',
    simulateNoNano: false, shieldBeforeCloud: true, onDeviceCharLimit: 6000,
  };

  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(getGenerativeModel).mockReturnValue({ generateContent: generate } as never);
    generate.mockResolvedValue({ response: {
      inferenceSource: InferenceSource.IN_CLOUD, text: () => 'Contact [EMAIL_2].',
    } });
    vi.stubGlobal('LanguageModel', undefined);
  });
  afterEach(() => vi.unstubAllGlobals());

  it('scrubs the complete fallback prompt and exposes the exact text sent to cloud', async () => {
    const result = await executeHybridAI(request);
    const payload = generate.mock.calls[0][0];
    for (const value of ['alice@example.com', 'bob@example.com', 'carol@example.com', '$178000']) {
      expect(payload).not.toContain(value);
    }
    expect(result.matches).toHaveLength(4);
    expect(result.scrubbedPrompt).toBe(payload);
    expect(result.content).toBe('Contact bob@example.com.');
    expect(getGenerativeModel).toHaveBeenCalledWith({}, expect.objectContaining({
      mode: InferenceMode.ONLY_IN_CLOUD,
    }));
  });

  it('tries ONLY_ON_DEVICE before a sanitized cloud fallback', async () => {
    vi.stubGlobal('LanguageModel', { availability: async () => 'available' });
    generate.mockRejectedValueOnce(new Error('Local model failed'));
    await executeHybridAI(request);
    expect(vi.mocked(getGenerativeModel).mock.calls.map((call) => 'mode' in call[1] ? call[1].mode : undefined)).toEqual([
      InferenceMode.ONLY_ON_DEVICE, InferenceMode.ONLY_IN_CLOUD,
    ]);
    expect(generate.mock.calls[0][0]).toContain('alice@example.com');
    expect(generate.mock.calls[1][0]).not.toContain('alice@example.com');
  });

  it('keeps successful local requests local without masking their contents', async () => {
    vi.stubGlobal('LanguageModel', { availability: async () => 'available' });
    generate.mockResolvedValueOnce({ response: {
      inferenceSource: InferenceSource.ON_DEVICE, text: () => 'Local answer',
    } });
    const result = await executeHybridAI(request);
    expect(result.inferenceSource).toBe('ON_DEVICE');
    expect(getGenerativeModel).toHaveBeenCalledTimes(1);
    expect(generate.mock.calls[0][0]).toContain('alice@example.com');
  });

  it.each(['shield-escalate', 'cross-note-synthesis', 'multimodal-extract'] as const)(
    'rejects cloud-only action %s in strict local mode before constructing a model', async (action) => {
      await expect(executeHybridAI({ ...request, action, routingMode: 'ONLY_ON_DEVICE' }))
        .rejects.toThrow(/ONLY_ON_DEVICE/);
      expect(getGenerativeModel).not.toHaveBeenCalled();
    },
  );

  it('never falls back when strict local inference is unavailable', async () => {
    await expect(executeHybridAI({ ...request, routingMode: 'ONLY_ON_DEVICE' }))
      .rejects.toThrow(/unavailable/);
    expect(getGenerativeModel).not.toHaveBeenCalled();
  });

  it('preserves the question and action when a long note escalates', async () => {
    const result = await executeHybridAI({ ...request, onDeviceCharLimit: 10 });
    expect(result.title).toBe('Note Q&A');
    expect(generate.mock.calls[0][0]).toContain('approve?');
    expect(generate.mock.calls[0][0]).not.toContain('30-Day Execution Plan');
  });

  it('falls back to local inference after a preferred cloud request fails', async () => {
    vi.stubGlobal('LanguageModel', { availability: async () => 'available' });
    generate.mockRejectedValueOnce(new Error('Offline')).mockResolvedValueOnce({ response: {
      inferenceSource: InferenceSource.ON_DEVICE, text: () => 'Offline answer',
    } });
    const result = await executeHybridAI({ ...request, routingMode: 'PREFER_IN_CLOUD' });
    expect(result.inferenceSource).toBe('ON_DEVICE');
  });
});
