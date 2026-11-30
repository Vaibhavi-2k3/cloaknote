import { getAI, GoogleAIBackend, type AI } from 'firebase/ai';
import { deleteApp, initializeApp, getApps, type FirebaseApp } from 'firebase/app';
import {
  initializeAppCheck,
  ReCaptchaV3Provider,
  type AppCheck,
} from 'firebase/app-check';
import {
  getAuth,
  GoogleAuthProvider,
  linkWithPopup,
  signInAnonymously,
  signInWithPopup,
  signOut,
  type Auth,
} from 'firebase/auth';
import { getFirestore, type Firestore } from 'firebase/firestore';
import {
  fetchAndActivate,
  getBoolean,
  getNumber,
  getRemoteConfig,
  getString,
  type RemoteConfig,
} from 'firebase/remote-config';
import type { RemoteRoutingConfig, RoutingPreference } from '../types/cloaknote';
import { resolveFirebaseConfig } from './firebaseConfig';
export { resolveFirebaseConfig, saveRuntimeFirebaseOverride } from './firebaseConfig';
export type { RuntimeFirebaseInput } from './firebaseConfig';
export { onIdTokenChanged } from 'firebase/auth';

export interface FirebaseBundle {
  app: FirebaseApp;
  ai: AI;
  auth: Auth;
  db: Firestore;
  appCheck: AppCheck | null;
  remoteConfig: RemoteConfig | null;
}

let cachedBundle: FirebaseBundle | null = null;
let managedApp: FirebaseApp | null = null;

export function getFirebaseBundle(): FirebaseBundle | null {
  if (cachedBundle) return cachedBundle;

  const { options, recaptchaSiteKey, appCheckDebugToken } = resolveFirebaseConfig();
  if (!options) return null;

  // Enable Firebase App Check debug token before initializing App Check when configured.
  if (appCheckDebugToken) {
    const globalObj = globalThis as Record<string, unknown>;
    globalObj.FIREBASE_APPCHECK_DEBUG_TOKEN =
      appCheckDebugToken === 'true' ? true : appCheckDebugToken;
  } else {
    delete (globalThis as Record<string, unknown>).FIREBASE_APPCHECK_DEBUG_TOKEN;
  }

  const apps = getApps();
  const matchingApp = apps.find((candidate) =>
    (candidate.name === '[DEFAULT]' || candidate.name === 'cloaknote') &&
    Object.entries(options).every(([key, value]) => candidate.options[key as keyof typeof options] === value));
  // Keep the default app name on ordinary installs so existing anonymous Auth sessions survive upgrades.
  const app = matchingApp ?? initializeApp(options,
    apps.some((candidate) => candidate.name === '[DEFAULT]') ? 'cloaknote' : undefined);
  managedApp = app;

  let appCheck: AppCheck | null = null;
  if (recaptchaSiteKey || appCheckDebugToken) {
    try {
      appCheck = initializeAppCheck(app, {
        provider: new ReCaptchaV3Provider(
          recaptchaSiteKey || 'debug-token-mode',
        ),
        isTokenAutoRefreshEnabled: true,
      });
    } catch {
      appCheck = null;
    }
  }

  const ai = getAI(app, { backend: new GoogleAIBackend() });
  const auth = getAuth(app);
  const db = getFirestore(app);

  let remoteConfig: RemoteConfig | null = null;
  try {
    remoteConfig = getRemoteConfig(app);
    remoteConfig.settings.minimumFetchIntervalMillis = 60_000;
    remoteConfig.defaultConfig = {
      default_inference_mode: 'PREFER_ON_DEVICE',
      cloud_fallback_model:
        import.meta.env.VITE_FIREBASE_CLOUD_MODEL || 'gemini-3.5-flash-lite',
      on_device_char_limit: 6000,
      enable_shield_by_default: true,
    };
  } catch {
    remoteConfig = null;
  }

  cachedBundle = { app, ai, auth, db, appCheck, remoteConfig };
  return cachedBundle;
}

export async function resetFirebaseBundle(): Promise<void> {
  const app = managedApp;
  managedApp = null;
  cachedBundle = null;
  if (app && getApps().includes(app)) await deleteApp(app);
}

function normalizeRoutingMode(raw: string): RoutingPreference {
  if (
    raw === 'PREFER_ON_DEVICE' ||
    raw === 'ONLY_ON_DEVICE' ||
    raw === 'PREFER_IN_CLOUD' ||
    raw === 'ONLY_IN_CLOUD'
  ) {
    return raw;
  }
  return 'PREFER_ON_DEVICE';
}

export async function loadRemoteRoutingConfig(
  bundle: FirebaseBundle | null = getFirebaseBundle(),
): Promise<RemoteRoutingConfig> {
  const fallbackModel =
    import.meta.env.VITE_FIREBASE_CLOUD_MODEL || 'gemini-3.5-flash-lite';

  if (!bundle?.remoteConfig) {
    return {
      defaultMode: 'PREFER_ON_DEVICE',
      cloudFallbackModel: fallbackModel,
      onDeviceCharLimit: 6000,
      enableShieldByDefault: true,
      source: 'defaults',
    };
  }

  try {
    await fetchAndActivate(bundle.remoteConfig);
    return {
      defaultMode: normalizeRoutingMode(
        getString(bundle.remoteConfig, 'default_inference_mode'),
      ),
      cloudFallbackModel:
        getString(bundle.remoteConfig, 'cloud_fallback_model') || fallbackModel,
      onDeviceCharLimit:
        Math.max(256, Math.min(100_000, getNumber(bundle.remoteConfig, 'on_device_char_limit') || 6000)),
      enableShieldByDefault: getBoolean(
        bundle.remoteConfig,
        'enable_shield_by_default',
      ),
      source: 'remote-config',
    };
  } catch {
    return {
      defaultMode: 'PREFER_ON_DEVICE',
      cloudFallbackModel: fallbackModel,
      onDeviceCharLimit: 6000,
      enableShieldByDefault: true,
      source: 'defaults',
    };
  }
}

export async function signInAsGuest(): Promise<void> {
  const bundle = getFirebaseBundle();
  if (!bundle) throw new Error('Firebase is not configured yet.');
  await signInAnonymously(bundle.auth);
}

export async function signInWithGoogleAccount(): Promise<void> {
  const bundle = getFirebaseBundle();
  if (!bundle) throw new Error('Firebase is not configured yet.');
  const provider = new GoogleAuthProvider();
  if (bundle.auth.currentUser?.isAnonymous) {
    await linkWithPopup(bundle.auth.currentUser, provider);
  } else {
    await signInWithPopup(bundle.auth, provider);
  }
}

export async function signOutAccount(): Promise<void> {
  const bundle = getFirebaseBundle();
  if (!bundle) return;
  await signOut(bundle.auth);
}
