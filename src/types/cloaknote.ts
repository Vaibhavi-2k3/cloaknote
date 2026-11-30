export type VaultScope = 'local' | 'synced';

export type RoutingPreference =
  | 'PREFER_ON_DEVICE'
  | 'ONLY_ON_DEVICE'
  | 'PREFER_IN_CLOUD'
  | 'ONLY_IN_CLOUD';

export type ExecutedSource = 'ON_DEVICE' | 'IN_CLOUD';

export type HybridActionKind =
  | 'summarize'
  | 'action-items'
  | 'pii-audit'
  | 'shield-escalate'
  | 'cross-note-synthesis'
  | 'multimodal-extract'
  | 'ask-note';

export interface NoteRecord {
  id: string;
  title: string;
  content: string;
  vault: VaultScope;
  tags: string[];
  createdAt: number;
  updatedAt: number;
  lastSummary?: string;
  syncedAt?: number;
  cloudRemovalPending?: boolean;
}

export interface RedactionMatch {
  token: string;
  category: 'EMAIL' | 'PHONE' | 'SECRET' | 'CURRENCY' | 'SSN_ID' | 'CARD' | 'PERSON_OR_ORG';
  original: string;
  source: 'pattern' | 'on-device-ai';
}

export interface TelemetryEntry {
  id: string;
  timestamp: number;
  noteId: string;
  noteTitle: string;
  action: HybridActionKind;
  requestedMode: RoutingPreference;
  inferenceSource: ExecutedSource;
  modelName: string;
  latencyMs: number;
  piiRedactedCount: number;
  offlineAtRun: boolean;
  simulatedNoNano: boolean;
  outputPreview: string;
  pipelineSteps?: Array<{
    step: string;
    source: ExecutedSource;
    latencyMs: number;
    detail: string;
  }>;
}

export interface DeviceCapabilityState {
  chromePromptApiSupported: boolean;
  onDeviceStatus: 'readily' | 'after-download' | 'no' | 'unknown';
  browserSummary: string;
  online: boolean;
}

export interface RemoteRoutingConfig {
  defaultMode: RoutingPreference;
  cloudFallbackModel: string;
  onDeviceCharLimit: number;
  enableShieldByDefault: boolean;
  source: 'remote-config' | 'defaults';
}
