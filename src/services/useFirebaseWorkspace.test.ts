import { act, cleanup, renderHook, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { User } from 'firebase/auth';
import type { FirebaseBundle } from './firebaseApp';
import { useAppStore } from '../store/useAppStore';
import { useFirebaseWorkspace } from './useFirebaseWorkspace';

const mocks = vi.hoisted(() => ({
  bundle: null as FirebaseBundle | null,
  onIdTokenChanged: vi.fn(), startCloudSync: vi.fn(), resetFirebaseBundle: vi.fn(),
  loadRemoteRoutingConfig: vi.fn(), initTinyBaseVault: vi.fn(),
}));
vi.mock('firebase/auth', () => ({ onIdTokenChanged: mocks.onIdTokenChanged }));
vi.mock('./firebaseConfig', () => ({ resolveFirebaseConfig: () => ({ options: mocks.bundle ? {} : null }) }));
vi.mock('./cloudSync', () => ({ startCloudSync: mocks.startCloudSync }));
vi.mock('../vault/tinybaseVault', () => ({ initTinyBaseVault: mocks.initTinyBaseVault }));
vi.mock('./firebaseApp', () => ({
  getFirebaseBundle: () => mocks.bundle, resetFirebaseBundle: mocks.resetFirebaseBundle,
  onIdTokenChanged: mocks.onIdTokenChanged,
  loadRemoteRoutingConfig: mocks.loadRemoteRoutingConfig,
}));

describe('Firebase workspace lifecycle', () => {
  const callbacks: Array<(user: User | null) => void> = [];
  const stopSync = vi.fn();
  const unsubscribe = vi.fn();
  const bundle = (projectId: string) => ({ app: { options: { projectId } }, auth: {}, appCheck: null }) as FirebaseBundle;
  const user = { uid: 'alice', email: null, displayName: null, isAnonymous: false } as User;
  const config = {
    defaultMode: 'PREFER_ON_DEVICE', cloudFallbackModel: 'test-cloud', onDeviceCharLimit: 6000,
    enableShieldByDefault: true, source: 'defaults',
  };
  beforeEach(() => {
    vi.clearAllMocks();
    callbacks.length = 0;
    mocks.bundle = null;
    mocks.initTinyBaseVault.mockResolvedValue(undefined);
    mocks.resetFirebaseBundle.mockResolvedValue(undefined);
    mocks.loadRemoteRoutingConfig.mockResolvedValue(config);
    mocks.startCloudSync.mockReturnValue(stopSync);
    mocks.onIdTokenChanged.mockImplementation((_auth, callback) => { callbacks.push(callback); return unsubscribe; });
    useAppStore.getState().setAuthSession(null, null);
    useAppStore.getState().setFirebaseStatus(false, false);
    useAppStore.getState().setRoutingMode('PREFER_ON_DEVICE');
  });
  afterEach(cleanup);

  it('attaches auth and sync after configuring Firebase for the first time', async () => {
    const hook = renderHook(() => useFirebaseWorkspace());
    await act(async () => {});
    expect(mocks.onIdTokenChanged).not.toHaveBeenCalled();
    mocks.bundle = bundle('project-a');
    await act(async () => hook.result.current());
    act(() => callbacks[0](user));
    expect(useAppStore.getState().vaultAccountKey).toBe('project-a:alice');
    expect(mocks.startCloudSync).toHaveBeenCalledWith(mocks.bundle, 'alice', 'project-a:alice');
  });

  it('stops old subscriptions and ignores stale callbacks when the project changes', async () => {
    mocks.bundle = bundle('project-a');
    const hook = renderHook(() => useFirebaseWorkspace());
    await waitFor(() => expect(callbacks).toHaveLength(1));
    act(() => callbacks[0](user));
    mocks.bundle = bundle('project-b');
    await act(async () => hook.result.current());
    expect(stopSync).toHaveBeenCalledTimes(1);
    expect(unsubscribe).toHaveBeenCalledTimes(1);
    act(() => callbacks[0](user));
    expect(useAppStore.getState().vaultAccountKey).toBeNull();
    act(() => callbacks[1](user));
    expect(useAppStore.getState().vaultAccountKey).toBe('project-b:alice');
  });

  it('does not replace a user-selected strict-local mode when Remote Config arrives late', async () => {
    let finishConfig!: (value: unknown) => void;
    mocks.bundle = bundle('project-a');
    mocks.loadRemoteRoutingConfig.mockImplementationOnce(() => new Promise((resolve) => { finishConfig = resolve; }));
    renderHook(() => useFirebaseWorkspace());
    await waitFor(() => expect(callbacks).toHaveLength(1));
    act(() => useAppStore.getState().setRoutingMode('ONLY_ON_DEVICE'));
    await act(async () => finishConfig({ ...config, defaultMode: 'ONLY_IN_CLOUD' }));
    expect(useAppStore.getState().routingMode).toBe('ONLY_ON_DEVICE');
  });

  it('removes account-specific state on sign-out and stops sync on unmount', async () => {
    mocks.bundle = bundle('project-a');
    const hook = renderHook(() => useFirebaseWorkspace());
    await waitFor(() => expect(callbacks).toHaveLength(1));
    act(() => callbacks[0](user));
    act(() => callbacks[0](null));
    expect(useAppStore.getState().vaultAccountKey).toBeNull();
    expect(useAppStore.getState().authUser).toBeNull();
    expect(stopSync).toHaveBeenCalledTimes(1);
    hook.unmount();
    expect(unsubscribe).toHaveBeenCalledTimes(1);
  });
});
