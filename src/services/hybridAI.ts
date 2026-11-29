import {
  getGenerativeModel,
  InferenceMode,
  InferenceSource,
  type InlineDataPart,
} from 'firebase/ai';
import type {
  DeviceCapabilityState,
  ExecutedSource,
  HybridActionKind,
  NoteRecord,
  RedactionMatch,
  RoutingPreference,
} from '../types/cloaknote';
import { rehydrateSensitiveData, scrubSensitiveData } from '../utils/piiShield';
import { getFirebaseBundle } from './firebaseApp';

interface BrowserLanguageModelGlobal {
  availability?: () => Promise<string>;
}

/**
 * Probes Chrome's built-in Prompt API (`LanguageModel`) used by Firebase AI Logic
 * for on-device Gemini Nano execution.
 */
export async function detectHybridCapabilities(): Promise<DeviceCapabilityState> {
  const online = typeof navigator !== 'undefined' ? navigator.onLine : true;
  const ua = typeof navigator !== 'undefined' ? navigator.userAgent : '';
  const isChrome = /Chrome\/(\d+)/.test(ua) && !/Edg\//.test(ua);
  const chromeMajor = isChrome ? Number(ua.match(/Chrome\/(\d+)/)?.[1] ?? 0) : 0;

  const lm = (globalThis as unknown as { LanguageModel?: BrowserLanguageModelGlobal })
    .LanguageModel;

  if (!lm || typeof lm.availability !== 'function') {
    return {
      chromePromptApiSupported: false,
      onDeviceStatus: 'no',
      browserSummary: isChrome
        ? `Chrome ${chromeMajor} detected without Prompt API enabled — Cloud Gemini fallback active.`
        : 'Non-Chrome or mobile browser detected — Cloud Gemini fallback active.',
      online,
    };
  }

  try {
    const rawStatus = await lm.availability();
    const normalized = rawStatus.toLowerCase();

    if (normalized === 'readily' || normalized === 'available') {
      return {
        chromePromptApiSupported: true,
        onDeviceStatus: 'readily',
        browserSummary: `Chrome ${chromeMajor || ''} Gemini Nano ready for zero-cost offline inference.`,
        online,
      };
    }

    if (normalized === 'after-download' || normalized === 'downloadable' || normalized === 'downloading') {
      return {
        chromePromptApiSupported: true,
        onDeviceStatus: 'after-download',
        browserSummary:
          'Chrome Prompt API detected; Gemini Nano model downloads on first on-device trigger.',
        online,
      };
    }

    return {
      chromePromptApiSupported: true,
      onDeviceStatus: 'no',
      browserSummary:
        'Prompt API present, but Gemini Nano is unavailable on this hardware — Cloud fallback active.',
      online,
    };
  } catch {
    return {
      chromePromptApiSupported: false,
      onDeviceStatus: 'unknown',
      browserSummary: 'Unable to probe on-device capability; using hybrid fallback.',
      online,
    };
  }
}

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

export function buildCrossNoteCorpus(notes: NoteRecord[]): string {
  return notes
    .map(
      (n, idx) =>
        `### Note ${idx + 1}: ${n.title || 'Untitled'} [${n.vault.toUpperCase()}]\n${n.content.trim()}`,
    )
    .join('\n\n---\n\n');
}

/**
 * Executes a single or two-stage hybrid inference request via Firebase AI Logic (`firebase/ai`).
 */
export async function executeHybridAI(req: HybridRunRequest): Promise<HybridRunResult> {
  const bundle = getFirebaseBundle();
  if (!bundle) {
    throw new Error(
      'Firebase project is not configured yet. Open Settings (top right) to paste your Firebase Web Config or populate .env.',
    );
  }

  // Two-stage hero pipeline: On-Device PII Guard -> Cloud Gemini Reasoning -> Local Re-hydration
  if (req.action === 'shield-escalate' || req.action === 'cross-note-synthesis') {
    return runShieldAndEscalatePipeline(req);
  }

  // Auto-escalate very long notes when PREFER_ON_DEVICE is chosen and shield is enabled
  const exceedsLocalBudget =
    req.noteContent.length > req.onDeviceCharLimit &&
    req.routingMode === 'PREFER_ON_DEVICE';

  if (exceedsLocalBudget && req.shieldBeforeCloud) {
    return runShieldAndEscalatePipeline(req);
  }

  const effectiveMode =
    req.action === 'multimodal-extract'
      ? mapRoutingPreferenceToInferenceMode('ONLY_IN_CLOUD', false)
      : mapRoutingPreferenceToInferenceMode(req.routingMode, req.simulateNoNano);

  const shouldScrub =
    req.shieldBeforeCloud &&
    (effectiveMode === InferenceMode.ONLY_IN_CLOUD ||
      effectiveMode === InferenceMode.PREFER_IN_CLOUD);

  const scrub = shouldScrub
    ? scrubSensitiveData(req.noteContent)
    : { scrubbedText: req.noteContent, matches: [] };

  const { title, prompt } = buildActionPrompt(
    req.action,
    req.noteTitle,
    scrub.scrubbedText,
    req.userQuestion,
  );

  req.onProgress?.(
    effectiveMode === InferenceMode.ONLY_IN_CLOUD
      ? `Routing to Cloud Gemini (${req.cloudModelName})…`
      : 'Evaluating on-device Gemini Nano availability…',
  );

  const startedAt = performance.now();
  const model = getGenerativeModel(bundle.ai, {
    mode: effectiveMode,
    inCloudParams: { model: req.cloudModelName },
  });

  const payload = req.imagePart ? [prompt, req.imagePart] : prompt;
  const result = await model.generateContent(payload);
  const latencyMs = Math.round(performance.now() - startedAt);
  const source = mapInferenceSource(result.response.inferenceSource);
  const rawText = result.response.text();
  const finalContent =
    scrub.matches.length > 0 ? rehydrateSensitiveData(rawText, scrub.matches) : rawText;

  return {
    title,
    content: finalContent,
    inferenceSource: source,
    modelName: source === 'ON_DEVICE' ? 'Gemini Nano (Browser)' : req.cloudModelName,
    latencyMs,
    matches: scrub.matches,
    scrubbedPrompt: shouldScrub ? scrub.scrubbedText : undefined,
    pipelineSteps: [
      {
        step: title,
        source,
        latencyMs,
        detail:
          source === 'ON_DEVICE'
            ? 'Executed locally via Chrome Prompt API (zero cloud egress).'
            : `Executed via Cloud Gemini (${req.cloudModelName}).`,
      },
    ],
  };
}

async function runShieldAndEscalatePipeline(
  req: HybridRunRequest,
): Promise<HybridRunResult> {
  const bundle = getFirebaseBundle();
  if (!bundle) {
    throw new Error('Firebase project is not configured yet.');
  }

  const pipelineSteps: HybridRunResult['pipelineSteps'] = [];
  let extraEntities: Array<{ original: string; category?: RedactionMatch['category'] }> =
    [];

  // Stage 1: Attempt local Gemini Nano NER scan when not simulating unavailable
  req.onProgress?.('Stage 1/2 — Scrubbing sensitive data on-device…');
  const stage1Start = performance.now();

  if (!req.simulateNoNano) {
    try {
      const localGuard = getGenerativeModel(bundle.ai, {
        mode: InferenceMode.ONLY_ON_DEVICE,
      });
      const nerPrompt = buildActionPrompt('pii-audit', req.noteTitle, req.noteContent);
      const nerResult = await localGuard.generateContent(nerPrompt.prompt);
      const rawJson = nerResult.response.text().trim();
      const jsonMatch = rawJson.match(/\[[\s\S]*\]/);
      if (jsonMatch) {
        const parsed = JSON.parse(jsonMatch[0]) as Array<{
          original?: string;
          category?: RedactionMatch['category'];
        }>;
        extraEntities = parsed
          .filter((entry) => typeof entry.original === 'string')
          .map((entry) => ({
            original: entry.original as string,
            category: entry.category ?? 'PERSON_OR_ORG',
          }));
      }
      pipelineSteps.push({
        step: 'Stage 1: On-Device PII Guard',
        source: 'ON_DEVICE',
        latencyMs: Math.round(performance.now() - stage1Start),
        detail: `Local Gemini Nano + pattern scanner identified ${extraEntities.length} semantic entities.`,
      });
    } catch {
      pipelineSteps.push({
        step: 'Stage 1: Deterministic Local Shield',
        source: 'ON_DEVICE',
        latencyMs: Math.round(performance.now() - stage1Start),
        detail: 'Local regex scrubber masked secrets, emails, phones, and amounts offline.',
      });
    }
  } else {
    pipelineSteps.push({
      step: 'Stage 1: Deterministic Local Shield',
      source: 'ON_DEVICE',
      latencyMs: Math.round(performance.now() - stage1Start),
      detail: 'Local pattern scrubber masked sensitive fields before cloud handoff.',
    });
  }

  const scrub = scrubSensitiveData(req.noteContent, extraEntities);

  // Stage 2: Send scrubbed note to Cloud Gemini
  req.onProgress?.(`Stage 2/2 — Escalating scrubbed prompt to ${req.cloudModelName}…`);
  const stage2Start = performance.now();
  const cloudModel = getGenerativeModel(bundle.ai, {
    mode: InferenceMode.PREFER_IN_CLOUD,
    inCloudParams: { model: req.cloudModelName },
  });

  const { title, prompt } = buildActionPrompt(
    req.action === 'cross-note-synthesis' ? 'cross-note-synthesis' : 'shield-escalate',
    req.noteTitle,
    scrub.scrubbedText,
  );
  const cloudResult = await cloudModel.generateContent(prompt);
  const stage2Latency = Math.round(performance.now() - stage2Start);
  const stage2Source = mapInferenceSource(cloudResult.response.inferenceSource);

  pipelineSteps.push({
    step: 'Stage 2: Cloud Synthesis & Re-hydration',
    source: stage2Source,
    latencyMs: stage2Latency,
    detail: `Cloud model (${req.cloudModelName}) reasoned over ${scrub.matches.length} masked tokens; originals restored locally.`,
  });

  const restoredText = rehydrateSensitiveData(cloudResult.response.text(), scrub.matches);
  const totalLatency = pipelineSteps.reduce((sum, s) => sum + s.latencyMs, 0);

  return {
    title,
    content: restoredText,
    inferenceSource: stage2Source,
    modelName: `Hybrid Shield → ${req.cloudModelName}`,
    latencyMs: totalLatency,
    matches: scrub.matches,
    scrubbedPrompt: scrub.scrubbedText,
    pipelineSteps,
  };
}
