import {
  getGenerativeModel,
  InferenceMode,
  InferenceSource,
  type InlineDataPart,
} from 'firebase/ai';
import type {
  ExecutedSource,
  HybridActionKind,
  RedactionMatch,
  RoutingPreference,
} from '../types/cloaknote';
import { rehydrateSensitiveData, scrubSensitiveData } from '../utils/piiShield';
import { getFirebaseBundle } from './firebaseApp';
import { detectHybridCapabilities } from './deviceCapabilities';
export { detectHybridCapabilities } from './deviceCapabilities';
export { buildCrossNoteCorpus } from '../utils/noteCorpus';

export function mapRoutingPreferenceToInferenceMode(
  preference: RoutingPreference,
  simulateNoNano: boolean,
): InferenceMode {
  if (simulateNoNano) {
    if (preference === 'ONLY_ON_DEVICE') {
      throw new Error(
        'On-device model simulation is set to "Unavailable", and mode is ONLY_ON_DEVICE (no cloud fallback allowed).',
      );
    }
    return InferenceMode.ONLY_IN_CLOUD;
  }

  switch (preference) {
    case 'ONLY_ON_DEVICE':
      return InferenceMode.ONLY_ON_DEVICE;
    case 'PREFER_IN_CLOUD':
      return InferenceMode.PREFER_IN_CLOUD;
    case 'ONLY_IN_CLOUD':
      return InferenceMode.ONLY_IN_CLOUD;
    case 'PREFER_ON_DEVICE':
    default:
      return InferenceMode.PREFER_ON_DEVICE;
  }
}

function mapInferenceSource(source?: InferenceSource): ExecutedSource {
  return source === InferenceSource.ON_DEVICE ? 'ON_DEVICE' : 'IN_CLOUD';
}

export interface HybridRunRequest {
  action: HybridActionKind;
  noteTitle: string;
  noteContent: string;
  userQuestion?: string;
  routingMode: RoutingPreference;
  cloudModelName: string;
  simulateNoNano: boolean;
  shieldBeforeCloud: boolean;
  onDeviceCharLimit: number;
  imagePart?: InlineDataPart;
  onProgress?: (stepLabel: string) => void;
}

export interface HybridRunResult {
  title: string;
  content: string;
  inferenceSource: ExecutedSource;
  modelName: string;
  latencyMs: number;
  matches: RedactionMatch[];
  scrubbedPrompt?: string;
  pipelineSteps: Array<{
    step: string;
    source: ExecutedSource;
    latencyMs: number;
    detail: string;
  }>;
}

function buildActionPrompt(
  action: HybridActionKind,
  noteTitle: string,
  body: string,
  userQuestion?: string,
): { title: string; prompt: string } {
  switch (action) {
    case 'summarize':
      return {
        title: 'Concise Brief',
        prompt: `Summarize the following note in clear Swiss editorial bullet points. Keep all concrete numbers, dates, and owners intact.\n\nTitle: ${noteTitle}\n\n${body}`,
      };
    case 'action-items':
      return {
        title: 'Extracted Action Items',
        prompt: `Extract an actionable markdown checklist (- [ ] ...) with owner, priority, and next step from this note. Be concise.\n\nTitle: ${noteTitle}\n\n${body}`,
      };
    case 'pii-audit':
      return {
        title: 'On-Device Privacy Audit',
        prompt: `List any sensitive names, organizations, emails, secrets, credentials, or financial figures in the text below as JSON array [{"original":"exact substring","category":"PERSON_OR_ORG"}]. Respond with valid JSON only.\n\n${body}`,
      };
    case 'ask-note':
      return {
        title: 'Note Q&A',
        prompt: `Answer the user's question accurately using only the provided note.\n\nQuestion: ${userQuestion || 'What are the key risks and decisions?'}\n\nNote (${noteTitle}):\n${body}`,
      };
    case 'multimodal-extract':
      return {
        title: 'Visual Capture Extraction',
        prompt: `Inspect the attached image and extract structured markdown notes, key figures, and action items cleanly.`,
      };
    case 'cross-note-synthesis':
      return {
        title: 'Cross-Note Hybrid Synthesis',
        prompt: `You are analyzing multiple privacy-scrubbed workspace notes where sensitive tokens appear as placeholders like [EMAIL_1], [SECRET_1], [AMOUNT_1], [ENTITY_1]. Preserve those exact placeholder tokens verbatim in your response so the client can restore them locally.\n\nSynthesize across all notes:\n1. Cross-Cutting Themes & Dependencies\n2. Consolidated Risk & Budget Summary\n3. Unified Action Roadmap (markdown table)\n\n${body}`,
      };
    case 'shield-escalate':
    default:
      return {
        title: 'Shielded Executive Synthesis',
        prompt: `You are analyzing a privacy-scrubbed note where sensitive tokens appear as placeholders like [EMAIL_1], [SECRET_1], [AMOUNT_1], [ENTITY_1]. Preserve those exact placeholder tokens verbatim in your response so the client can restore them locally.\n\nProduce:\n1. Executive Root-Cause / Situation Brief\n2. Prioritized 30-Day Execution Plan (markdown table)\n3. Risk & Compliance Mitigation\n\nTitle: ${noteTitle}\n\n${body}`,
      };
  }
}

/** Enforces routing before passing any user data to the Firebase SDK. */
export async function executeHybridAI(req: HybridRunRequest): Promise<HybridRunResult> {
  const bundle = getFirebaseBundle();
  if (!bundle) {
    throw new Error(
      'Firebase project is not configured yet. Open Settings (top right) to paste your Firebase Web Config or populate .env.',
    );
  }

  const cloudAction = req.action === 'shield-escalate' ||
    req.action === 'cross-note-synthesis' || req.action === 'multimodal-extract';
  if (req.routingMode === 'ONLY_ON_DEVICE' && cloudAction) {
    throw new Error('This action requires cloud inference. ONLY_ON_DEVICE does not allow cloud requests.');
  }
  if (req.routingMode === 'ONLY_ON_DEVICE' && req.simulateNoNano) {
    throw new Error('Gemini Nano is simulated unavailable. ONLY_ON_DEVICE does not allow cloud fallback.');
  }

  const { title, prompt: originalPrompt } = buildActionPrompt(
    req.action,
    req.noteTitle,
    req.noteContent,
    req.userQuestion,
  );
  const startedAt = performance.now();
  const pipelineSteps: HybridRunResult['pipelineSteps'] = [];

  const runLocal = async (): Promise<HybridRunResult> => {
    req.onProgress?.('Running on-device Gemini Nano…');
    const text = await generateLocally(originalPrompt, req.simulateNoNano);
    const latencyMs = Math.round(performance.now() - startedAt);
    return {
      title, content: text, inferenceSource: 'ON_DEVICE',
      modelName: 'Gemini Nano (Browser)', latencyMs, matches: [],
      pipelineSteps: [{ step: title, source: 'ON_DEVICE', latencyMs,
        detail: 'Executed locally via Chrome Prompt API.' }],
    };
  };

  const runCloud = async (): Promise<HybridRunResult> => {
    const shield = req.shieldBeforeCloud || req.action === 'shield-escalate' ||
      req.action === 'cross-note-synthesis';
    let extraEntities: Array<{ original: string; category?: RedactionMatch['category'] }> = [];
    const guardStart = performance.now();
    if (shield && cloudAction && req.action !== 'multimodal-extract' && !req.simulateNoNano) {
      req.onProgress?.('Detecting sensitive entities on-device…');
      try {
        const audit = buildActionPrompt('pii-audit', '',
          `${req.noteTitle}\n${req.noteContent}\n${req.userQuestion ?? ''}`);
        const raw = await generateLocally(audit.prompt, false);
        const parsed: unknown = JSON.parse(raw.match(/\[[\s\S]*\]/)?.[0] ?? '[]');
        if (Array.isArray(parsed)) {
          extraEntities = parsed.filter((entry): entry is { original: string } =>
            entry !== null && typeof entry === 'object' && typeof entry.original === 'string')
            .map((entry) => ({ original: entry.original, category: 'PERSON_OR_ORG' }));
        }
      } catch {
        // The deterministic scanner still runs when Nano or valid NER output is unavailable.
      }
    }
    const scrub = shield ? scrubSensitiveData(originalPrompt, extraEntities)
      : { scrubbedText: originalPrompt, matches: [] };
    const prompt = shield
      ? `Preserve all bracketed privacy placeholders verbatim; never guess their values.\n\n${scrub.scrubbedText}`
      : originalPrompt;
    if (shield) pipelineSteps.push({
      step: 'Local PII Shield', source: 'ON_DEVICE',
      latencyMs: Math.round(performance.now() - guardStart),
      detail: `${scrub.matches.length} sensitive values masked across the complete prompt.`,
    });
    req.onProgress?.(`Routing to Cloud Gemini (${req.cloudModelName})…`);
    const cloudStart = performance.now();
    // Never let the SDK choose a cloud fallback using an unsanitized local prompt.
    const model = getGenerativeModel(bundle.ai, {
      mode: InferenceMode.ONLY_IN_CLOUD,
      inCloudParams: { model: req.cloudModelName },
    });
    const result = await model.generateContent(req.imagePart ? [prompt, req.imagePart] : prompt);
    const source = mapInferenceSource(result.response.inferenceSource);
    pipelineSteps.push({ step: title, source,
      latencyMs: Math.round(performance.now() - cloudStart),
      detail: `Executed via ${req.cloudModelName}; masked values restored locally.` });
    return {
      title, content: rehydrateSensitiveData(result.response.text(), scrub.matches),
      inferenceSource: source, modelName: req.cloudModelName,
      latencyMs: Math.round(performance.now() - startedAt), matches: scrub.matches,
      scrubbedPrompt: prompt, pipelineSteps,
    };
  };

  if (req.routingMode === 'ONLY_ON_DEVICE') return runLocal();
  if (cloudAction || req.routingMode === 'ONLY_IN_CLOUD') return runCloud();
  if (req.routingMode === 'PREFER_IN_CLOUD') {
    try { return await runCloud(); } catch { return runLocal(); }
  }
  if (!req.simulateNoNano && originalPrompt.length <= req.onDeviceCharLimit) {
    try { return await runLocal(); } catch {
      // Explicit cloud fallback below sanitizes the request first.
    }
  }
  return runCloud();
}

async function generateLocally(prompt: string, simulatedUnavailable: boolean): Promise<string> {
  // In non-browser SDK builds ONLY_ON_DEVICE may be ignored. Fail before constructing a model.
  const capability = await detectHybridCapabilities();
  if (simulatedUnavailable || typeof window === 'undefined' ||
      !capability.chromePromptApiSupported || capability.onDeviceStatus === 'no' ||
      capability.onDeviceStatus === 'unknown') {
    throw new Error('On-device Gemini Nano is unavailable. No cloud request was made.');
  }
  const bundle = getFirebaseBundle();
  if (!bundle) throw new Error('Firebase is not configured yet.');
  const model = getGenerativeModel(bundle.ai, { mode: InferenceMode.ONLY_ON_DEVICE });
  const result = await model.generateContent(prompt);
  if (result.response.inferenceSource !== InferenceSource.ON_DEVICE) {
    throw new Error('The on-device model did not report on-device execution.');
  }
  return result.response.text();
}
