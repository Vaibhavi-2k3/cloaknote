import {
  collection,
  deleteDoc,
  doc,
  onSnapshot,
  orderBy,
  query,
  setDoc,
} from 'firebase/firestore';
import type { NoteRecord, TelemetryEntry } from '../types/cloaknote';
import { useAppStore } from '../store/useAppStore';
import {
  accountQueueTable, acknowledgeSyncOperation, flushVaultPersistence,
  getAccountNote, getPendingSyncOperations, reconcileSyncedNotes, vaultStore,
} from '../vault/tinybaseVault';
import { getFirebaseBundle, type FirebaseBundle } from './firebaseApp';

/**
 * Syncs ONLY notes explicitly assigned to the 'synced' vault to Cloud Firestore.
 * Private 'local' vault notes never touch Firestore.
 */
export async function syncNoteToFirestore(
  userId: string,
  note: NoteRecord,
  bundle: FirebaseBundle | null = getFirebaseBundle(),
): Promise<void> {
  if (note.vault !== 'synced') return;
  if (!bundle || bundle.auth.currentUser?.uid !== userId) throw new Error('The sync account changed.');

  const ref = doc(bundle.db, 'users', userId, 'notes', note.id);
  await setDoc(ref, {
    id: note.id,
    title: note.title,
    content: note.content,
    vault: note.vault,
    tags: note.tags,
    createdAt: note.createdAt,
    updatedAt: note.updatedAt,
    lastSummary: note.lastSummary ?? '',
    syncedAt: Date.now(),
  });
}

export async function deleteSyncedNoteFromFirestore(
  userId: string,
  noteId: string,
  bundle: FirebaseBundle | null = getFirebaseBundle(),
): Promise<void> {
  if (!bundle || bundle.auth.currentUser?.uid !== userId) throw new Error('The sync account changed.');
  const ref = doc(bundle.db, 'users', userId, 'notes', noteId);
  await deleteDoc(ref);
}

export function startCloudSync(bundle: FirebaseBundle, userId: string, accountKey: string): () => void {
  let stopped = false;
  let running = false;
  let subscriptionError = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let subscriptionRetry: ReturnType<typeof setTimeout> | undefined;
  let unsubscribe: (() => void) | undefined;
  const active = () => !stopped && useAppStore.getState().vaultAccountKey === accountKey &&
    bundle.auth.currentUser?.uid === userId;
  const updateCount = () => {
    if (active()) useAppStore.getState().setSyncStatus({
      pendingSyncCount: getPendingSyncOperations(accountKey).length,
    });
  };
  const schedule = (delay = 900) => {
    updateCount();
    if (!active() || running) return;
    clearTimeout(timer);
    timer = setTimeout(() => void flush(), delay);
  };
  const flush = async () => {
    if (!active() || running || !navigator.onLine) return;
    running = true;
    useAppStore.getState().setSyncStatus({ syncing: true });
    let failed = false;
    try {
      await flushVaultPersistence();
      // Drain all dirty notes and deletion tombstones, regardless of editor selection.
      while (active()) {
        const operation = getPendingSyncOperations(accountKey)[0];
        if (!operation) break;
        if (operation.operation === 'upsert') {
          const note = getAccountNote(accountKey, operation.noteId);
          if (note) await syncNoteToFirestore(userId, note, bundle);
        } else {
          await deleteSyncedNoteFromFirestore(userId, operation.noteId, bundle);
        }
        if (!active()) return;
        acknowledgeSyncOperation(accountKey, operation);
        await flushVaultPersistence();
        updateCount();
      }
      if (active() && !subscriptionError) useAppStore.getState().setSyncStatus({ syncError: null });
    } catch (error) {
      failed = true;
      if (active()) useAppStore.getState().setSyncStatus({
        syncError: `Cloud sync failed; changes remain queued. ${error instanceof Error ? error.message : 'Retrying shortly.'}`,
      });
    } finally {
      running = false;
      if (active()) {
        useAppStore.getState().setSyncStatus({ syncing: false });
        if (failed) schedule(5000);
        else if (getPendingSyncOperations(accountKey).length) schedule();
      }
    }
  };
  const subscribe = () => {
    if (!active()) return;
    unsubscribe?.();
    const q = query(collection(bundle.db, 'users', userId, 'notes'), orderBy('updatedAt', 'desc'));
    unsubscribe = onSnapshot(q, { includeMetadataChanges: true }, (snapshot) => {
      if (!active() || snapshot.metadata.hasPendingWrites) return;
      subscriptionError = false;
      if (!getPendingSyncOperations(accountKey).length) useAppStore.getState().setSyncStatus({ syncError: null });
      const notes: NoteRecord[] = snapshot.docs.map((snap) => {
        const data = snap.data();
        return {
          id: snap.id, title: String(data.title ?? 'Untitled Note'), content: String(data.content ?? ''),
          vault: 'synced', tags: Array.isArray(data.tags) ? data.tags.map(String) : [],
          createdAt: Number(data.createdAt ?? Date.now()), updatedAt: Number(data.updatedAt ?? Date.now()),
          lastSummary: data.lastSummary ? String(data.lastSummary) : undefined,
          syncedAt: Number(data.syncedAt ?? Date.now()),
        };
      });
      reconcileSyncedNotes(accountKey, notes, !snapshot.metadata.fromCache);
      updateCount();
    }, (error) => {
      if (!active()) return;
      subscriptionError = true;
      useAppStore.getState().setSyncStatus({ syncError: `Cannot receive cloud updates: ${error.message}` });
      subscriptionRetry = setTimeout(subscribe, 5000);
    });
  };
  const listener = vaultStore.addTableListener(accountQueueTable(accountKey), () => schedule());
  const onOnline = () => schedule(0);
  window.addEventListener('online', onOnline);
  subscribe();
  schedule(0);
  return () => {
    stopped = true;
    clearTimeout(timer);
    clearTimeout(subscriptionRetry);
    unsubscribe?.();
    vaultStore.delListener(listener);
    window.removeEventListener('online', onOnline);
  };
}

export async function logTelemetryToFirestore(
  userId: string,
  entry: TelemetryEntry,
): Promise<void> {
  const bundle = getFirebaseBundle();
  if (!bundle || bundle.auth.currentUser?.uid !== userId) return;
  const ref = doc(bundle.db, 'users', userId, 'telemetry', entry.id);
  await setDoc(ref, {
    id: entry.id,
    timestamp: entry.timestamp,
    action: entry.action,
    requestedMode: entry.requestedMode,
    inferenceSource: entry.inferenceSource,
    modelName: entry.modelName,
    latencyMs: entry.latencyMs,
    piiRedactedCount: entry.piiRedactedCount,
    offlineAtRun: entry.offlineAtRun,
  });
}
