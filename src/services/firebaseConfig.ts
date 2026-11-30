import type { FirebaseOptions } from 'firebase/app';

const RUNTIME_CONFIG_KEY = 'cloaknote_firebase_config_v1';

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
    const parsed = JSON.parse(raw) as Partial<RuntimeFirebaseInput> | null;
    if (!parsed || typeof parsed.apiKey !== 'string' || !parsed.apiKey ||
        typeof parsed.projectId !== 'string' || !parsed.projectId ||
        typeof parsed.appId !== 'string' || !parsed.appId) return null;
    return {
      apiKey: parsed.apiKey, projectId: parsed.projectId, appId: parsed.appId,
      authDomain: parsed.authDomain || `${parsed.projectId}.firebaseapp.com`,
      storageBucket: parsed.storageBucket || `${parsed.projectId}.firebasestorage.app`,
      messagingSenderId: parsed.messagingSenderId || '',
      recaptchaSiteKey: parsed.recaptchaSiteKey, appCheckDebugToken: parsed.appCheckDebugToken,
    };
  } catch { return null; }
}

export function saveRuntimeFirebaseOverride(input: RuntimeFirebaseInput | null): void {
  if (!input) localStorage.removeItem(RUNTIME_CONFIG_KEY);
  else localStorage.setItem(RUNTIME_CONFIG_KEY, JSON.stringify(input));
}

/** Resolves configuration without downloading or initializing Firebase services. */
export function resolveFirebaseConfig(): {
  options: FirebaseOptions | null;
  recaptchaSiteKey: string;
  appCheckDebugToken: string;
} {
  const override = readRuntimeOverride();
  const apiKey = override?.apiKey || import.meta.env.VITE_FIREBASE_API_KEY || '';
  const projectId = override?.projectId || import.meta.env.VITE_FIREBASE_PROJECT_ID || '';
  const appId = override?.appId || import.meta.env.VITE_FIREBASE_APP_ID || '';
  const recaptchaSiteKey = override?.recaptchaSiteKey ?? import.meta.env.VITE_FIREBASE_RECAPTCHA_SITE_KEY ?? '';
  const appCheckDebugToken = override?.appCheckDebugToken ?? import.meta.env.VITE_FIREBASE_APPCHECK_DEBUG_TOKEN ?? '';
  return {
    options: apiKey && projectId && appId ? {
      apiKey, projectId, appId,
      authDomain: override?.authDomain || import.meta.env.VITE_FIREBASE_AUTH_DOMAIN || `${projectId}.firebaseapp.com`,
      storageBucket: override?.storageBucket || import.meta.env.VITE_FIREBASE_STORAGE_BUCKET || `${projectId}.firebasestorage.app`,
      messagingSenderId: override?.messagingSenderId || import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID || '',
    } : null,
    recaptchaSiteKey, appCheckDebugToken,
  };
}
