import { getAI, GoogleAIBackend, type AI } from 'firebase/ai';
import { initializeApp, getApps, type FirebaseApp, type FirebaseOptions } from 'firebase/app';
import {
  initializeAppCheck,
  ReCaptchaV3Provider,
  type AppCheck,
} from 'firebase/app-check';
import {
  getAuth,
  GoogleAuthProvider,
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

const RUNTIME_CONFIG_KEY = 'cloaknote_firebase_config_v1';

export interface FirebaseBundle {
  app: FirebaseApp;
  ai: AI;
  auth: Auth;
  db: Firestore;
  appCheck: AppCheck | null;
  remoteConfig: RemoteConfig | null;
}

export interface RuntimeFirebaseInput {
  apiKey: string;
  authDomain: string;
  projectId: string;
  storageBucket?: string;
  messagingSenderId?: string;
  appId: string;
  recaptchaSiteKey?: string;
  appCheckDebugToken?: string;
}

function readRuntimeOverride(): RuntimeFirebaseInput | null {
  try {
    const raw = localStorage.getItem(RUNTIME_CONFIG_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<RuntimeFirebaseInput>;
    if (!parsed.apiKey || !parsed.projectId || !parsed.appId) return null;
    return {
      apiKey: parsed.apiKey,
      authDomain: parsed.authDomain || `${parsed.projectId}.firebaseapp.com`,
      projectId: parsed.projectId,
      storageBucket: parsed.storageBucket || `${parsed.projectId}.firebasestorage.app`,
      messagingSenderId: parsed.messagingSenderId || '',
      appId: parsed.appId,
      recaptchaSiteKey: parsed.recaptchaSiteKey,
      appCheckDebugToken: parsed.appCheckDebugToken,
    };
  } catch {
    return null;
  }
}

export function saveRuntimeFirebaseOverride(input: RuntimeFirebaseInput | null): void {
  try {
    if (!input) {
      localStorage.removeItem(RUNTIME_CONFIG_KEY);
      return;
    }
    localStorage.setItem(RUNTIME_CONFIG_KEY, JSON.stringify(input));
  } catch {
    // Ignore storage issues
  }
}

export function resolveFirebaseConfig(): {
  options: FirebaseOptions | null;
  recaptchaSiteKey: string;
  appCheckDebugToken: string;
} {
  const override = readRuntimeOverride();
  const apiKey = override?.apiKey || import.meta.env.VITE_FIREBASE_API_KEY || '';
  const projectId = override?.projectId || import.meta.env.VITE_FIREBASE_PROJECT_ID || '';
  const appId = override?.appId || import.meta.env.VITE_FIREBASE_APP_ID || '';
  const authDomain =
    override?.authDomain ||
    import.meta.env.VITE_FIREBASE_AUTH_DOMAIN ||
    (projectId ? `${projectId}.firebaseapp.com` : '');
  const storageBucket =
    override?.storageBucket ||
    import.meta.env.VITE_FIREBASE_STORAGE_BUCKET ||
    (projectId ? `${projectId}.firebasestorage.app` : '');
  const messagingSenderId =
    override?.messagingSenderId || import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID || '';

  const recaptchaSiteKey =
    override?.recaptchaSiteKey || import.meta.env.VITE_FIREBASE_RECAPTCHA_SITE_KEY || '';
  const appCheckDebugToken =
    override?.appCheckDebugToken ||
    import.meta.env.VITE_FIREBASE_APPCHECK_DEBUG_TOKEN ||
    '';

  if (!apiKey || !projectId || !appId) {
    return { options: null, recaptchaSiteKey, appCheckDebugToken };
  }

  return {
    options: {
      apiKey,
      authDomain,
      projectId,
      storageBucket,
      messagingSenderId,
      appId,
    },
    recaptchaSiteKey,
    appCheckDebugToken,
  };
}

let cachedBundle: FirebaseBundle | null = null;

export function getFirebaseBundle(): FirebaseBundle | null {
  if (cachedBundle) return cachedBundle;

  const { options, recaptchaSiteKey, appCheckDebugToken } = resolveFirebaseConfig();
  if (!options) return null;

  // Enable Firebase App Check debug token before initializing App Check when configured.
  if (appCheckDebugToken) {
    const globalObj = globalThis as Record<string, unknown>;
    globalObj.FIREBASE_APPCHECK_DEBUG_TOKEN =
      appCheckDebugToken === 'true' ? true : appCheckDebugToken;
  }

  const app = getApps().length > 0 ? getApps()[0] : initializeApp(options);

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

export function resetFirebaseBundle(): void {
  cachedBundle = null;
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

export async function loadRemoteRoutingConfig(): Promise<RemoteRoutingConfig> {
  const bundle = getFirebaseBundle();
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
        getNumber(bundle.remoteConfig, 'on_device_char_limit') || 6000,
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
  await signInWithPopup(bundle.auth, provider);
}

export async function signOutAccount(): Promise<void> {
  const bundle = getFirebaseBundle();
  if (!bundle) return;
  await signOut(bundle.auth);
}
