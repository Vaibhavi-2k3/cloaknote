import { create } from 'zustand';
import type {
  DeviceCapabilityState,
  ExecutedSource,
  RedactionMatch,
  RemoteRoutingConfig,
  RoutingPreference,
  TelemetryEntry,
  VaultScope,
} from '../types/cloaknote';

export type EditorViewMode = 'split' | 'write' | 'preview';

export interface ActiveAIOutput {
  title: string;
  content: string;
  source: ExecutedSource;
  modelName: string;
  latencyMs: number;
  matches: RedactionMatch[];
  scrubbedPrompt?: string;
  actionLabel: string;
  pipelineSteps?: TelemetryEntry['pipelineSteps'];
}

export interface AuthUserSummary {
  uid: string;
  email: string | null;
  displayName: string | null;
  isAnonymous: boolean;
}

interface AppState {
  selectedNoteId: string;
  vaultFilter: 'all' | VaultScope;
  searchQuery: string;
  editorView: EditorViewMode;

  routingMode: RoutingPreference;
  shieldBeforeCloud: boolean;
  simulateNoNano: boolean;

  isRunningAI: boolean;
  activeRunStep: string | null;
  aiError: string | null;
  latestOutput: ActiveAIOutput | null;
  telemetry: TelemetryEntry[];

  deviceCapability: DeviceCapabilityState;
  remoteConfig: RemoteRoutingConfig;
  authUser: AuthUserSummary | null;
  firebaseConfigured: boolean;
  appCheckActive: boolean;
  settingsOpen: boolean;

  setSelectedNoteId: (id: string) => void;
  setVaultFilter: (filter: 'all' | VaultScope) => void;
  setSearchQuery: (query: string) => void;
  setEditorView: (view: EditorViewMode) => void;
  setRoutingMode: (mode: RoutingPreference) => void;
  setShieldBeforeCloud: (enabled: boolean) => void;
  setSimulateNoNano: (enabled: boolean) => void;
  setRunningAI: (running: boolean, step?: string | null) => void;
  setAIError: (error: string | null) => void;
  setLatestOutput: (output: ActiveAIOutput | null) => void;
  addTelemetryEntry: (entry: TelemetryEntry) => void;
  clearTelemetry: () => void;
  setDeviceCapability: (cap: Partial<DeviceCapabilityState>) => void;
  setRemoteConfig: (cfg: RemoteRoutingConfig) => void;
  setAuthUser: (user: AuthUserSummary | null) => void;
  setFirebaseStatus: (configured: boolean, appCheckActive: boolean) => void;
  setSettingsOpen: (open: boolean) => void;
}

const TELEMETRY_STORAGE_KEY = 'cloaknote_telemetry_v1';

function loadSavedTelemetry(): TelemetryEntry[] {
  try {
    const raw = localStorage.getItem(TELEMETRY_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.slice(0, 40) : [];
  } catch {
    return [];
  }
}

export const useAppStore = create<AppState>((set) => ({
  selectedNoteId: 'note-incident-vault',
  vaultFilter: 'all',
  searchQuery: '',
  editorView: 'split',

  routingMode: 'PREFER_ON_DEVICE',
  shieldBeforeCloud: true,
  simulateNoNano: false,

  isRunningAI: false,
  activeRunStep: null,
  aiError: null,
  latestOutput: null,
  telemetry: loadSavedTelemetry(),

  deviceCapability: {
    chromePromptApiSupported: false,
    onDeviceStatus: 'unknown',
    browserSummary: 'Checking browser capabilities…',
    online: typeof navigator !== 'undefined' ? navigator.onLine : true,
  },
  remoteConfig: {
    defaultMode: 'PREFER_ON_DEVICE',
    cloudFallbackModel:
      import.meta.env.VITE_FIREBASE_CLOUD_MODEL || 'gemini-3.5-flash-lite',
    onDeviceCharLimit: 6000,
    enableShieldByDefault: true,
    source: 'defaults',
  },
  authUser: null,
  firebaseConfigured: false,
  appCheckActive: false,
  settingsOpen: false,

  setSelectedNoteId: (selectedNoteId) => set({ selectedNoteId, aiError: null }),
  setVaultFilter: (vaultFilter) => set({ vaultFilter }),
  setSearchQuery: (searchQuery) => set({ searchQuery }),
  setEditorView: (editorView) => set({ editorView }),
  setRoutingMode: (routingMode) => set({ routingMode }),
  setShieldBeforeCloud: (shieldBeforeCloud) => set({ shieldBeforeCloud }),
  setSimulateNoNano: (simulateNoNano) => set({ simulateNoNano }),
  setRunningAI: (isRunningAI, activeRunStep = null) =>
    set({ isRunningAI, activeRunStep, aiError: isRunningAI ? null : undefined }),
  setAIError: (aiError) => set({ aiError, isRunningAI: false, activeRunStep: null }),
  setLatestOutput: (latestOutput) => set({ latestOutput }),
  addTelemetryEntry: (entry) =>
    set((state) => {
      const next = [entry, ...state.telemetry].slice(0, 40);
      try {
        localStorage.setItem(TELEMETRY_STORAGE_KEY, JSON.stringify(next));
      } catch {
        // Ignore quota errors
      }
      return { telemetry: next };
    }),
  clearTelemetry: () => {
    try {
      localStorage.removeItem(TELEMETRY_STORAGE_KEY);
    } catch {
      // Ignore
    }
    set({ telemetry: [] });
  },
  setDeviceCapability: (cap) =>
    set((state) => ({
      deviceCapability: { ...state.deviceCapability, ...cap },
    })),
  setRemoteConfig: (remoteConfig) => set({ remoteConfig }),
  setAuthUser: (authUser) => set({ authUser }),
  setFirebaseStatus: (firebaseConfigured, appCheckActive) =>
    set({ firebaseConfigured, appCheckActive }),
  setSettingsOpen: (settingsOpen) => set({ settingsOpen }),
}));
