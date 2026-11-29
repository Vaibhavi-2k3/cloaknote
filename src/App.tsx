import { onAuthStateChanged } from 'firebase/auth';
import type { InlineDataPart } from 'firebase/ai';
import { useCallback, useEffect } from 'react';
import styles from './App.module.css';
import { HybridInspector } from './components/HybridInspector';
import { NoteEditor } from './components/NoteEditor';
import { SettingsModal } from './components/SettingsModal';
import { Sidebar } from './components/Sidebar';
import { TopBar } from './components/TopBar';
import {
  fetchSyncedNotesFromFirestore,
  logTelemetryToFirestore,
  syncNoteToFirestore,
} from './services/cloudSync';
import {
  getFirebaseBundle,
  loadRemoteRoutingConfig,
} from './services/firebaseApp';
import {
  buildCrossNoteCorpus,
  detectHybridCapabilities,
  executeHybridAI,
} from './services/hybridAI';
import { useAppStore } from './store/useAppStore';
import type { HybridActionKind, TelemetryEntry } from './types/cloaknote';
import {
  initTinyBaseVault,
  upsertSyncedNotes,
  useNotesList,
} from './vault/tinybaseVault';

async function fileToInlineDataPart(file: File): Promise<InlineDataPart> {
  const buffer = await file.arrayBuffer();
  const bytes = new Uint8Array(buffer);
  let binary = '';
  for (let i = 0; i < bytes.byteLength; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return {
    inlineData: {
      data: btoa(binary),
      mimeType: file.type || 'image/png',
    },
  };
}

export function App() {
  const notes = useNotesList();
  const {
    selectedNoteId,
    setSelectedNoteId,
    routingMode,
    setRoutingMode,
    shieldBeforeCloud,
    setShieldBeforeCloud,
    simulateNoNano,
    remoteConfig,
    setRemoteConfig,
    authUser,
    setAuthUser,
    setFirebaseStatus,
    setDeviceCapability,
    setRunningAI,
    setAIError,
    setLatestOutput,
    addTelemetryEntry,
    deviceCapability,
  } = useAppStore();

  const activeNote =
    notes.find((n) => n.id === selectedNoteId) ?? notes[0] ?? undefined;

  const initFirebaseState = useCallback(async () => {
    const bundle = getFirebaseBundle();
    if (!bundle) {
      setFirebaseStatus(false, false);
      setAuthUser(null);
      return;
    }

    setFirebaseStatus(true, Boolean(bundle.appCheck));

    const rc = await loadRemoteRoutingConfig();
    setRemoteConfig(rc);
    if (rc.source === 'remote-config') {
      setRoutingMode(rc.defaultMode);
      setShieldBeforeCloud(rc.enableShieldByDefault);
    }
  }, [setAuthUser, setFirebaseStatus, setRemoteConfig, setRoutingMode, setShieldBeforeCloud]);

  useEffect(() => {
    void initTinyBaseVault();
    void initFirebaseState();

    const refreshCaps = () => {
      void detectHybridCapabilities().then(setDeviceCapability);
    };
    refreshCaps();

    window.addEventListener('online', refreshCaps);
    window.addEventListener('offline', refreshCaps);
    return () => {
      window.removeEventListener('online', refreshCaps);
      window.removeEventListener('offline', refreshCaps);
    };
  }, [initFirebaseState, setDeviceCapability]);

  useEffect(() => {
    const bundle = getFirebaseBundle();
    if (!bundle) return;

    const unsub = onAuthStateChanged(bundle.auth, (user) => {
      if (!user) {
        setAuthUser(null);
        return;
      }
      setAuthUser({
        uid: user.uid,
        email: user.email,
        displayName: user.displayName,
        isAnonymous: user.isAnonymous,
      });
      void fetchSyncedNotesFromFirestore(user.uid)
        .then(upsertSyncedNotes)
        .catch(() => {});
    });

    return unsub;
  }, [setAuthUser]);

  useEffect(() => {
    if (!activeNote && notes[0]) {
      setSelectedNoteId(notes[0].id);
    }
  }, [activeNote, notes, setSelectedNoteId]);

  // Debounced Firestore sync strictly for notes in the 'synced' vault
  useEffect(() => {
    if (!activeNote || activeNote.vault !== 'synced' || !authUser) return;
    const timer = window.setTimeout(() => {
      void syncNoteToFirestore(authUser.uid, activeNote).catch(() => {});
    }, 900);
    return () => window.clearTimeout(timer);
  }, [activeNote, authUser]);

  const recordRun = useCallback(
    async (
      action: HybridActionKind,
      noteId: string,
      noteTitle: string,
      result: Awaited<ReturnType<typeof executeHybridAI>>,
    ) => {
      setLatestOutput({
        title: result.title,
        content: result.content,
        source: result.inferenceSource,
        modelName: result.modelName,
        latencyMs: result.latencyMs,
        matches: result.matches,
        scrubbedPrompt: result.scrubbedPrompt,
        actionLabel: action,
        pipelineSteps: result.pipelineSteps,
      });

      const entry: TelemetryEntry = {
        id: `run-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        timestamp: Date.now(),
        noteId,
        noteTitle,
        action,
        requestedMode: routingMode,
        inferenceSource: result.inferenceSource,
        modelName: result.modelName,
        latencyMs: result.latencyMs,
        piiRedactedCount: result.matches.length,
        offlineAtRun: !deviceCapability.online,
        simulatedNoNano: simulateNoNano,
        outputPreview: result.content.slice(0, 140),
        pipelineSteps: result.pipelineSteps,
      };
      addTelemetryEntry(entry);

      if (authUser) {
        void logTelemetryToFirestore(authUser.uid, entry).catch(() => {});
      }
    },
    [
      addTelemetryEntry,
      authUser,
      deviceCapability.online,
      routingMode,
      setLatestOutput,
      simulateNoNano,
    ],
  );

  const handleRunAction = async (
    action: HybridActionKind,
    userQuestion?: string,
  ) => {
    const isCrossNote = action === 'cross-note-synthesis';
    if (!isCrossNote && !activeNote) return;
    if (isCrossNote && notes.length === 0) return;

    const targetId = isCrossNote ? 'workspace-all' : activeNote!.id;
    const targetTitle = isCrossNote
      ? `All ${notes.length} Workspace Notes`
      : activeNote!.title;
    const targetContent = isCrossNote
      ? buildCrossNoteCorpus(notes)
      : activeNote!.content;

    setRunningAI(true, 'Initializing Firebase AI Logic…');
    try {
      const result = await executeHybridAI({
        action,
        noteTitle: targetTitle,
        noteContent: targetContent,
        userQuestion,
        routingMode,
        cloudModelName: remoteConfig.cloudFallbackModel,
        simulateNoNano,
        shieldBeforeCloud,
        onDeviceCharLimit: remoteConfig.onDeviceCharLimit,
        onProgress: (step) => setRunningAI(true, step),
      });
      await recordRun(action, targetId, targetTitle, result);
      setRunningAI(false, null);
    } catch (err) {
      setAIError(
        err instanceof Error ? err.message : 'Hybrid inference failed.',
      );
    }
  };

  const handleImageExtract = async (file: File) => {
    if (!activeNote) return;
    setRunningAI(true, `Uploading ${file.name} for Cloud Gemini extraction…`);
    try {
      const imagePart = await fileToInlineDataPart(file);
      const result = await executeHybridAI({
        action: 'multimodal-extract',
        noteTitle: activeNote.title,
        noteContent: activeNote.content,
        routingMode: 'ONLY_IN_CLOUD',
        cloudModelName: remoteConfig.cloudFallbackModel,
        simulateNoNano: false,
        shieldBeforeCloud: false,
        onDeviceCharLimit: remoteConfig.onDeviceCharLimit,
        imagePart,
        onProgress: (step) => setRunningAI(true, step),
      });
      await recordRun(
        'multimodal-extract',
        activeNote.id,
        activeNote.title,
        result,
      );
      setRunningAI(false, null);
    } catch (err) {
      setAIError(
        err instanceof Error ? err.message : 'Image extraction failed.',
      );
    }
  };

  return (
    <div className={styles.shell}>
      <TopBar />
      <main className={styles.workspace}>
        <Sidebar notes={notes} />
        <NoteEditor
          note={activeNote}
          allNotes={notes}
          onImageExtract={(file) => void handleImageExtract(file)}
        />
        <HybridInspector
          note={activeNote}
          notesCount={notes.length}
          onRunAction={handleRunAction}
        />
      </main>
      <SettingsModal onReinitializeFirebase={initFirebaseState} />
    </div>
  );
}
export default App;
