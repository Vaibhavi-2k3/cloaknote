import type { InlineDataPart } from 'firebase/ai';
import { lazy, Suspense, useCallback, useEffect } from 'react';
import styles from './App.module.css';
import { HybridInspector } from './components/HybridInspector';
import { NoteEditor } from './components/NoteEditor';
import { Sidebar } from './components/Sidebar';
import { TopBar } from './components/TopBar';
import { useFirebaseWorkspace } from './services/useFirebaseWorkspace';
import { detectHybridCapabilities } from './services/deviceCapabilities';
import type { HybridRunResult } from './services/hybridAI';
import { buildCrossNoteCorpus } from './utils/noteCorpus';
import { useAppStore } from './store/useAppStore';
import type { HybridActionKind, TelemetryEntry } from './types/cloaknote';
import { useNotesList } from './vault/tinybaseVault';

const SettingsModal = lazy(() => import('./components/SettingsModal').then((module) => ({
  default: module.SettingsModal,
})));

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
  const reinitializeFirebase = useFirebaseWorkspace();
  const notes = useNotesList();
  const {
    selectedNoteId,
    setSelectedNoteId,
    routingMode,
    shieldBeforeCloud,
    simulateNoNano,
    remoteConfig,
    authUser,
    setDeviceCapability,
    setRunningAI,
    setAIError,
    setLatestOutput,
    addTelemetryEntry,
    deviceCapability,
    vaultReady,
    storageError,
    syncError,
    settingsOpen,
  } = useAppStore();

  const activeNote =
    notes.find((n) => n.id === selectedNoteId) ?? notes[0] ?? undefined;

  useEffect(() => {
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
  }, [setDeviceCapability]);

  useEffect(() => {
    if (activeNote && selectedNoteId !== activeNote.id) {
      setSelectedNoteId(activeNote.id);
    }
  }, [activeNote, selectedNoteId, setSelectedNoteId]);

  const recordRun = useCallback(
    async (
      action: HybridActionKind,
      noteId: string,
      noteTitle: string,
      result: HybridRunResult,
    ) => {
      setLatestOutput({
        noteId,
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
        const accountAtRun = useAppStore.getState().vaultAccountKey;
        void import('./services/cloudSync').then((module) => {
          if (useAppStore.getState().vaultAccountKey === accountAtRun) {
            return module.logTelemetryToFirestore(authUser.uid, entry);
          }
        }).catch((error: unknown) => {
          if (useAppStore.getState().vaultAccountKey !== accountAtRun) return;
          useAppStore.getState().setSyncStatus({
            syncError: `AI completed, but telemetry could not sync: ${error instanceof Error ? error.message : String(error)}`,
          });
        });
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
    if (useAppStore.getState().isRunningAI) return;
    const accountAtStart = useAppStore.getState().vaultAccountKey;
    const stillCurrent = () => useAppStore.getState().vaultAccountKey === accountAtStart;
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
      const { executeHybridAI } = await import('./services/hybridAI');
      if (!stillCurrent()) return;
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
        onProgress: (step) => { if (stillCurrent()) setRunningAI(true, step); },
      });
      if (!stillCurrent()) return;
      await recordRun(action, targetId, targetTitle, result);
      setRunningAI(false, null);
    } catch (err) {
      if (!stillCurrent()) return;
      setAIError(
        err instanceof Error ? err.message : 'Hybrid inference failed.',
      );
    }
  };

  const handleImageExtract = async (file: File) => {
    if (!activeNote || useAppStore.getState().isRunningAI) return;
    const accountAtStart = useAppStore.getState().vaultAccountKey;
    const stillCurrent = () => useAppStore.getState().vaultAccountKey === accountAtStart;
    setRunningAI(true, `Uploading ${file.name} for Cloud Gemini extraction…`);
    try {
      const imagePart = await fileToInlineDataPart(file);
      const { executeHybridAI } = await import('./services/hybridAI');
      if (!stillCurrent()) return;
      const result = await executeHybridAI({
        action: 'multimodal-extract',
        noteTitle: activeNote.title,
        noteContent: activeNote.content,
        routingMode,
        cloudModelName: remoteConfig.cloudFallbackModel,
        simulateNoNano,
        shieldBeforeCloud: false,
        onDeviceCharLimit: remoteConfig.onDeviceCharLimit,
        imagePart,
        onProgress: (step) => { if (stillCurrent()) setRunningAI(true, step); },
      });
      if (!stillCurrent()) return;
      await recordRun(
        'multimodal-extract',
        activeNote.id,
        activeNote.title,
        result,
      );
      setRunningAI(false, null);
    } catch (err) {
      if (!stillCurrent()) return;
      setAIError(
        err instanceof Error ? err.message : 'Image extraction failed.',
      );
    }
  };

  return (
    <div className={styles.shell}>
      <TopBar />
      {storageError && <div className={styles.notice} role="alert">{storageError}</div>}
      {syncError && <div className={styles.notice} role="alert">{syncError}</div>}
      <main className={styles.workspace}>
        {vaultReady ? <>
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
        </> : <div className={styles.loading} role="status">Loading saved notes…</div>}
      </main>
      {settingsOpen && <Suspense fallback={null}>
        <SettingsModal onReinitializeFirebase={reinitializeFirebase} />
      </Suspense>}
    </div>
  );
}
export default App;
