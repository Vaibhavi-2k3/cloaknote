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
  noteId: string;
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
  vaultAccountKey: string | null;
  vaultReady: boolean;
  storageError: string | null;
  syncError: string | null;
  pendingSyncCount: number;
  syncing: boolean;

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
  setAuthSession: (user: AuthUserSummary | null, accountKey: string | null) => void;
  setVaultReady: (ready: boolean) => void;
  setStorageError: (error: string | null) => void;
  setSyncStatus: (status: Partial<Pick<AppState, 'syncError' | 'pendingSyncCount' | 'syncing'>>) => void;
  setFirebaseStatus: (configured: boolean, appCheckActive: boolean) => void;
  setSettingsOpen: (open: boolean) => void;
}

const telemetryStorageKey = (accountKey: string | null) =>
  `cloaknote_telemetry_v2:${accountKey ?? 'local'}`;

function loadSavedTelemetry(accountKey: string | null): TelemetryEntry[] {
  try {
    const raw = localStorage.getItem(telemetryStorageKey(accountKey));
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.slice(0, 40) : [];
  } catch {
    return [];
  }
}

export const useAppStore = create<AppState>((set, get) => ({
  selectedNoteId: 'note-incident-vault',
  vaultFilter: 'all',
  searchQuery: '',
  editorView: 'write',

  routingMode: 'PREFER_ON_DEVICE',
  shieldBeforeCloud: true,
  simulateNoNano: false,

  isRunningAI: false,
  activeRunStep: null,
  aiError: null,
  latestOutput: null,
  telemetry: loadSavedTelemetry(null),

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
  vaultAccountKey: null,
  vaultReady: false,
  storageError: null,
  syncError: null,
  pendingSyncCount: 0,
  syncing: false,

  setSelectedNoteId: (selectedNoteId) => set({ selectedNoteId, aiError: null }),
  setVaultFilter: (vaultFilter) => set({ vaultFilter }),
  setSearchQuery: (searchQuery) => set({ searchQuery }),
  setEditorView: (editorView) => set({ editorView }),
  setRoutingMode: (routingMode) => set({ routingMode }),
  setShieldBeforeCloud: (shieldBeforeCloud) => set({ shieldBeforeCloud }),
  setSimulateNoNano: (simulateNoNano) => set({ simulateNoNano }),
  setRunningAI: (isRunningAI, activeRunStep = null) =>
    set((state) => ({ isRunningAI, activeRunStep, aiError: isRunningAI ? null : state.aiError })),
  setAIError: (aiError) => set({ aiError, isRunningAI: false, activeRunStep: null }),
  setLatestOutput: (latestOutput) => set({ latestOutput }),
  addTelemetryEntry: (entry) =>
    set((state) => {
      const next = [entry, ...state.telemetry].slice(0, 40);
      try {
        localStorage.setItem(telemetryStorageKey(state.vaultAccountKey), JSON.stringify(next));
      } catch {
        // Ignore quota errors
      }
      return { telemetry: next };
    }),
  clearTelemetry: () => {
    try {
      localStorage.removeItem(telemetryStorageKey(get().vaultAccountKey));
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
  setAuthSession: (authUser, vaultAccountKey) => set((state) => ({
    authUser, vaultAccountKey,
    ...(state.vaultAccountKey !== vaultAccountKey ? {
      latestOutput: null, telemetry: loadSavedTelemetry(vaultAccountKey),
      aiError: null, isRunningAI: false, activeRunStep: null,
      syncError: null, pendingSyncCount: 0, syncing: false,
    } : {}),
  })),
  setVaultReady: (vaultReady) => set({ vaultReady }),
  setStorageError: (storageError) => set({ storageError }),
  setSyncStatus: (status) => set(status),
  setFirebaseStatus: (firebaseConfigured, appCheckActive) =>
    set({ firebaseConfigured, appCheckActive }),
  setSettingsOpen: (settingsOpen) => set({ settingsOpen }),
}));
