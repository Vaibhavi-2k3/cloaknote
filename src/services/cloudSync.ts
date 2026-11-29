import {
  collection,
  deleteDoc,
  doc,
  getDocs,
  orderBy,
  query,
  setDoc,
} from 'firebase/firestore';
import type { NoteRecord, TelemetryEntry } from '../types/cloaknote';
import { getFirebaseBundle } from './firebaseApp';

/**
 * Syncs ONLY notes explicitly assigned to the 'synced' vault to Cloud Firestore.
 * Private 'local' vault notes never touch Firestore.
 */
export async function syncNoteToFirestore(
  userId: string,
  note: NoteRecord,
): Promise<void> {
  if (note.vault !== 'synced') return;
  const bundle = getFirebaseBundle();
  if (!bundle) return;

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
): Promise<void> {
  const bundle = getFirebaseBundle();
  if (!bundle) return;
  const ref = doc(bundle.db, 'users', userId, 'notes', noteId);
  await deleteDoc(ref);
}

export async function fetchSyncedNotesFromFirestore(
  userId: string,
): Promise<NoteRecord[]> {
  const bundle = getFirebaseBundle();
  if (!bundle) return [];

  const q = query(
    collection(bundle.db, 'users', userId, 'notes'),
    orderBy('updatedAt', 'desc'),
  );
  const snapshot = await getDocs(q);
  return snapshot.docs.map((snap) => {
    const data = snap.data();
    return {
      id: snap.id,
      title: String(data.title ?? 'Untitled Note'),
      content: String(data.content ?? ''),
      vault: 'synced',
      tags: Array.isArray(data.tags) ? data.tags.map(String) : [],
      createdAt: Number(data.createdAt ?? Date.now()),
      updatedAt: Number(data.updatedAt ?? Date.now()),
      lastSummary: data.lastSummary ? String(data.lastSummary) : undefined,
      syncedAt: Number(data.syncedAt ?? Date.now()),
    };
  });
}

export async function logTelemetryToFirestore(
  userId: string,
  entry: TelemetryEntry,
): Promise<void> {
  const bundle = getFirebaseBundle();
  if (!bundle) return;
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
