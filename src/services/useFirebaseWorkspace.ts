import { useCallback, useEffect, useRef } from 'react';
import { useAppStore } from '../store/useAppStore';
import { initTinyBaseVault } from '../vault/tinybaseVault';
import { resolveFirebaseConfig } from './firebaseConfig';

/** Owns auth/sync subscriptions across startup, account changes and runtime reconfiguration. */
export function useFirebaseWorkspace() {
  const generation = useRef(0);
  const cleanup = useRef<(() => void) | null>(null);
  const initialize = useCallback(async (reset = false) => {
    const current = ++generation.current;
    cleanup.current?.();
    cleanup.current = null;
    const state = useAppStore.getState();
    state.setAuthSession(null, null);
    state.setFirebaseStatus(false, false);
    if (reset) {
      const { resetFirebaseBundle } = await import('./firebaseApp');
      await resetFirebaseBundle();
    }
    await initTinyBaseVault();
    if (current !== generation.current) return;
    if (!resolveFirebaseConfig().options) return;
    const [{ getFirebaseBundle, loadRemoteRoutingConfig, onIdTokenChanged }, { startCloudSync }] =
      await Promise.all([import('./firebaseApp'), import('./cloudSync')]);
    if (current !== generation.current) return;
    const bundle = getFirebaseBundle();
    if (!bundle) return;
    state.setFirebaseStatus(true, Boolean(bundle.appCheck));
    let stopSync: (() => void) | undefined;
    const unsubscribe = onIdTokenChanged(bundle.auth, (user) => {
      if (current !== generation.current) return;
      stopSync?.();
      stopSync = undefined;
      state.setAuthSession(user ? {
        uid: user.uid, email: user.email, displayName: user.displayName, isAnonymous: user.isAnonymous,
      } : null, user ? `${bundle.app.options.projectId}:${user.uid}` : null);
      if (user) stopSync = startCloudSync(bundle, user.uid, `${bundle.app.options.projectId}:${user.uid}`);
    }, (error) => {
      if (current === generation.current) state.setSyncStatus({ syncError: `Authentication failed: ${error.message}` });
    });
    cleanup.current = () => { unsubscribe(); stopSync?.(); };
    // Remote Config must not delay attaching authentication or overwrite a newer connection.
    void loadRemoteRoutingConfig(bundle).then((config) => {
      if (current !== generation.current) return;
      state.setRemoteConfig(config);
      if (useAppStore.getState().routingMode === state.routingMode) state.setRoutingMode(config.defaultMode);
      if (useAppStore.getState().shieldBeforeCloud === state.shieldBeforeCloud) {
        state.setShieldBeforeCloud(config.enableShieldByDefault);
      }
    });
  }, []);

  useEffect(() => {
    void initialize().catch((error: unknown) => useAppStore.getState().setSyncStatus({
      syncError: `Could not initialize the workspace: ${error instanceof Error ? error.message : String(error)}`,
    }));
    return () => {
      generation.current++;
      cleanup.current?.();
      cleanup.current = null;
    };
  }, [initialize]);

  return useCallback(() => initialize(true), [initialize]);
}
