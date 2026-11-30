import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useAppStore } from '../store/useAppStore';
import {
  createVaultNote, getAccountNote, getPendingSyncOperations,
  updateVaultNote, vaultStore,
} from '../vault/tinybaseVault';
import { startCloudSync } from './cloudSync';
import type { FirebaseBundle } from './firebaseApp';

const firestore = vi.hoisted(() => ({ setDoc: vi.fn(), deleteDoc: vi.fn(), onSnapshot: vi.fn() }));
vi.mock('firebase/firestore', () => ({
  ...firestore,
  doc: (_db: unknown, ...path: string[]) => path.join('/'),
  collection: (_db: unknown, ...path: string[]) => path.join('/'),
  query: (path: string) => path,
  orderBy: vi.fn(),
}));
vi.mock('./firebaseApp', () => ({ getFirebaseBundle: () => null }));

describe('account-scoped cloud sync', () => {
  const account = 'project:alice';
  const stops: Array<() => void> = [];
  let bundle: FirebaseBundle;
  let receive: (snapshot: unknown) => void;
  let receiveError: (error: Error) => void;
  const session = (uid: string) => useAppStore.getState().setAuthSession({
    uid, email: null, displayName: null, isAnonymous: false,
  }, `project:${uid}`);

  beforeEach(() => {
    vi.useFakeTimers();
    vi.clearAllMocks();
    vaultStore.delTables();
    session('alice');
    useAppStore.getState().setSyncStatus({ syncError: null, syncing: false, pendingSyncCount: 0 });
    bundle = { auth: { currentUser: { uid: 'alice' } }, db: {} } as FirebaseBundle;
    firestore.setDoc.mockResolvedValue(undefined);
    firestore.deleteDoc.mockResolvedValue(undefined);
    firestore.onSnapshot.mockImplementation((_query, _options, next, error) => {
      receive = next; receiveError = error; return vi.fn();
    });
  });
  afterEach(() => {
    stops.splice(0).forEach((stop) => stop());
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('uploads every dirty note even after the editor selection changes', async () => {
    stops.push(startCloudSync(bundle, 'alice', account));
    const first = createVaultNote('synced');
    updateVaultNote(first.id, { content: 'First edit' });
    const second = createVaultNote('synced');
    updateVaultNote(second.id, { content: 'Second edit' });
    useAppStore.getState().setSelectedNoteId('another-note');
    await vi.advanceTimersByTimeAsync(900);
    expect(firestore.setDoc).toHaveBeenCalledTimes(2);
    expect(firestore.setDoc).toHaveBeenCalledWith(`users/alice/notes/${first.id}`,
      expect.objectContaining({ content: 'First edit' }));
    expect(firestore.setDoc).toHaveBeenCalledWith(`users/alice/notes/${second.id}`,
      expect.objectContaining({ content: 'Second edit' }));
    expect(getPendingSyncOperations(account)).toEqual([]);
  });

  it('retains failed writes and retries them while showing the error', async () => {
    createVaultNote('synced');
    firestore.setDoc.mockRejectedValueOnce(new Error('Permission denied'));
    stops.push(startCloudSync(bundle, 'alice', account));
    await vi.advanceTimersByTimeAsync(0);
    expect(getPendingSyncOperations(account)).toHaveLength(1);
    expect(useAppStore.getState().syncError).toContain('Permission denied');
    await vi.advanceTimersByTimeAsync(5000);
    expect(firestore.setDoc).toHaveBeenCalledTimes(2);
    expect(getPendingSyncOperations(account)).toEqual([]);
    expect(useAppStore.getState().syncError).toBeNull();
  });

  it('retains offline edits and sends them after connectivity returns', async () => {
    const online = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    createVaultNote('synced');
    stops.push(startCloudSync(bundle, 'alice', account));
    await vi.advanceTimersByTimeAsync(0);
    expect(firestore.setDoc).not.toHaveBeenCalled();
    expect(getPendingSyncOperations(account)).toHaveLength(1);
    online.mockReturnValue(true);
    window.dispatchEvent(new Event('online'));
    await vi.advanceTimersByTimeAsync(0);
    expect(firestore.setDoc).toHaveBeenCalledTimes(1);
    expect(getPendingSyncOperations(account)).toEqual([]);
  });

  it('uploads newer edits after an in-flight older version completes', async () => {
    let finishUpload!: () => void;
    firestore.setDoc.mockImplementationOnce(() => new Promise<void>((resolve) => { finishUpload = resolve; }));
    const note = createVaultNote('synced');
    stops.push(startCloudSync(bundle, 'alice', account));
    await vi.advanceTimersByTimeAsync(0);
    updateVaultNote(note.id, { content: 'Edited during upload' });
    finishUpload();
    await vi.advanceTimersByTimeAsync(0);
    expect(firestore.setDoc).toHaveBeenCalledTimes(2);
    expect(firestore.setDoc.mock.calls[1][1].content).toBe('Edited during upload');
    expect(getPendingSyncOperations(account)).toEqual([]);
  });

  it('does not dispatch a previous account’s queued notes after switching accounts', async () => {
    const old = createVaultNote('synced');
    const stopOld = startCloudSync(bundle, 'alice', account);
    stops.push(stopOld);
    session('bob');
    stopOld();
    const bobBundle = { auth: { currentUser: { uid: 'bob' } }, db: {} } as FirebaseBundle;
    const current = createVaultNote('synced');
    stops.push(startCloudSync(bobBundle, 'bob', 'project:bob'));
    await vi.advanceTimersByTimeAsync(900);
    expect(firestore.setDoc).toHaveBeenCalledTimes(1);
    expect(firestore.setDoc.mock.calls[0][0]).toBe(`users/bob/notes/${current.id}`);
    expect(getPendingSyncOperations(account)[0].noteId).toBe(old.id);
  });

  it('only makes a note local after the cloud deletion is acknowledged', async () => {
    const note = createVaultNote('synced');
    stops.push(startCloudSync(bundle, 'alice', account));
    await vi.advanceTimersByTimeAsync(0);
    updateVaultNote(note.id, { vault: 'local' });
    firestore.deleteDoc.mockRejectedValueOnce(new Error('Offline'));
    await vi.advanceTimersByTimeAsync(900);
    expect(getAccountNote(account, note.id)?.cloudRemovalPending).toBe(true);
    await vi.advanceTimersByTimeAsync(5000);
    expect(getAccountNote(account, note.id)).toBeNull();
    expect(vaultStore.getCell('notes', note.id, 'vault')).toBe('local');
  });

  it('receives remote updates/deletions and ignores callbacks belonging to an old account', () => {
    stops.push(startCloudSync(bundle, 'alice', account));
    const remote = { id: 'remote-note', title: 'Remote', content: 'Cloud edit', updatedAt: 20 };
    const snapshot = (docs: typeof remote[]) => ({
      metadata: { hasPendingWrites: false, fromCache: false },
      docs: docs.map((note) => ({ id: note.id, data: () => note })),
    });
    receive(snapshot([remote]));
    expect(getAccountNote(account, remote.id)?.content).toBe('Cloud edit');
    receive(snapshot([]));
    expect(getAccountNote(account, remote.id)).toBeNull();
    session('bob');
    receive(snapshot([remote]));
    expect(getAccountNote(account, remote.id)).toBeNull();
  });

  it('keeps subscription errors visible and retries terminal listeners', async () => {
    stops.push(startCloudSync(bundle, 'alice', account));
    receiveError(new Error('Cannot read notes'));
    await vi.advanceTimersByTimeAsync(0);
    expect(useAppStore.getState().syncError).toContain('Cannot read notes');
    await vi.advanceTimersByTimeAsync(5000);
    expect(firestore.onSnapshot).toHaveBeenCalledTimes(2);
  });
});
