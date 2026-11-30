import { deleteApp, getApps, initializeApp } from 'firebase/app';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  getFirebaseBundle, resetFirebaseBundle, resolveFirebaseConfig,
  saveRuntimeFirebaseOverride, signInWithGoogleAccount,
} from './firebaseApp';

const auth = vi.hoisted(() => ({
  user: null as { uid: string; isAnonymous: boolean } | null,
  linkWithPopup: vi.fn(), signInWithPopup: vi.fn(),
}));
vi.mock('firebase/ai', () => ({ getAI: () => ({}), GoogleAIBackend: class {} }));
vi.mock('firebase/firestore', () => ({ getFirestore: () => ({}) }));
vi.mock('firebase/app-check', () => ({ initializeAppCheck: () => ({}), ReCaptchaV3Provider: class {} }));
vi.mock('firebase/auth', () => ({
  getAuth: () => ({ currentUser: auth.user }), GoogleAuthProvider: class {},
  linkWithPopup: auth.linkWithPopup, signInWithPopup: auth.signInWithPopup,
  signInAnonymously: vi.fn(), signOut: vi.fn(),
  onIdTokenChanged: vi.fn(),
}));
vi.mock('firebase/remote-config', () => ({
  getRemoteConfig: () => { throw new Error('Remote Config unavailable in this test'); },
  fetchAndActivate: vi.fn(), getString: vi.fn(), getBoolean: vi.fn(), getNumber: vi.fn(),
}));

describe('runtime Firebase configuration', () => {
  const config = (projectId: string) => ({
    apiKey: 'test-api-key', projectId, appId: '1:123:web:test', authDomain: `${projectId}.firebaseapp.com`,
  });
  beforeEach(async () => {
    await resetFirebaseBundle();
    localStorage.clear();
    vi.clearAllMocks();
    auth.user = null;
    for (const key of ['API_KEY', 'PROJECT_ID', 'APP_ID', 'RECAPTCHA_SITE_KEY', 'APPCHECK_DEBUG_TOKEN']) {
      vi.stubEnv(`VITE_FIREBASE_${key}`, '');
    }
  });
  afterEach(async () => {
    await resetFirebaseBundle();
    await Promise.all(getApps().map(deleteApp));
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  it('connects to the new project after resetting an existing connection', async () => {
    saveRuntimeFirebaseOverride(config('project-a'));
    const first = getFirebaseBundle();
    expect(first?.app.name).toBe('[DEFAULT]');
    saveRuntimeFirebaseOverride(config('project-b'));
    await resetFirebaseBundle();
    const second = getFirebaseBundle();
    expect(second?.app.options.projectId).toBe('project-b');
    expect(second?.app).not.toBe(first?.app);
  });

  it('does not reuse an unrelated Firebase app', () => {
    initializeApp(config('unrelated'));
    saveRuntimeFirebaseOverride(config('cloaknote-project'));
    expect(getFirebaseBundle()?.app.options.projectId).toBe('cloaknote-project');
  });

  it('clears stale App Check debug configuration when explicitly disabled', async () => {
    vi.stubEnv('VITE_FIREBASE_APPCHECK_DEBUG_TOKEN', 'true');
    saveRuntimeFirebaseOverride(config('project-a'));
    getFirebaseBundle();
    expect((globalThis as Record<string, unknown>).FIREBASE_APPCHECK_DEBUG_TOKEN).toBe(true);
    saveRuntimeFirebaseOverride({ ...config('project-a'), appCheckDebugToken: '' });
    await resetFirebaseBundle();
    getFirebaseBundle();
    expect(resolveFirebaseConfig().appCheckDebugToken).toBe('');
    expect((globalThis as Record<string, unknown>).FIREBASE_APPCHECK_DEBUG_TOKEN).toBeUndefined();
  });

  it('reports configuration storage failures instead of claiming the override was saved', () => {
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('Storage full'); });
    expect(() => saveRuntimeFirebaseOverride(config('project-a'))).toThrow('Storage full');
  });

  it('links a guest to Google without discarding the guest UID', async () => {
    saveRuntimeFirebaseOverride(config('project-a'));
    auth.user = { uid: 'guest-id', isAnonymous: true };
    await signInWithGoogleAccount();
    expect(auth.linkWithPopup).toHaveBeenCalledWith(auth.user, expect.anything());
    expect(auth.signInWithPopup).not.toHaveBeenCalled();
  });
});
