import { RefreshCw, X } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import {
  resolveFirebaseConfig,
  saveRuntimeFirebaseOverride,
} from '../services/firebaseConfig';
import { useAppStore } from '../store/useAppStore';
import styles from './SettingsModal.module.css';

interface SettingsModalProps {
  onReinitializeFirebase: () => Promise<void>;
}

export function SettingsModal({ onReinitializeFirebase }: SettingsModalProps) {
  const {
    settingsOpen,
    setSettingsOpen,
    deviceCapability,
    remoteConfig,
    firebaseConfigured,
    appCheckActive,
    simulateNoNano,
    setSimulateNoNano,
  } = useAppStore();

  const existing = resolveFirebaseConfig();

  const [apiKey, setApiKey] = useState(existing.options?.apiKey || '');
  const [projectId, setProjectId] = useState(existing.options?.projectId || '');
  const [appId, setAppId] = useState(existing.options?.appId || '');
  const [authDomain, setAuthDomain] = useState(existing.options?.authDomain || '');
  const [recaptchaSiteKey, setRecaptchaSiteKey] = useState(
    existing.recaptchaSiteKey || '',
  );
  const [appCheckDebugToken, setAppCheckDebugToken] = useState(
    existing.appCheckDebugToken || '',
  );
  const [savedNotice, setSavedNotice] = useState('');
  const [saveError, setSaveError] = useState('');
  const [saving, setSaving] = useState(false);

  if (!settingsOpen) return null;

  const handleSave = async (e: FormEvent) => {
    e.preventDefault();
    if (!apiKey.trim() || !projectId.trim() || !appId.trim()) return;

    setSaving(true);
    setSaveError('');
    setSavedNotice('');
    try {
      saveRuntimeFirebaseOverride({
        apiKey: apiKey.trim(),
        projectId: projectId.trim(),
        appId: appId.trim(),
        authDomain: authDomain.trim() || `${projectId.trim()}.firebaseapp.com`,
        recaptchaSiteKey: recaptchaSiteKey.trim(),
        appCheckDebugToken: appCheckDebugToken.trim(),
      });
      await onReinitializeFirebase();
      setSavedNotice('Firebase configuration applied.');
    } catch (error) {
      setSaveError(error instanceof Error ? error.message : 'Could not connect to Firebase.');
    } finally { setSaving(false); }
  };

  const handleClearOverride = async () => {
    setSaving(true);
    setSaveError('');
    setSavedNotice('');
    try {
      saveRuntimeFirebaseOverride(null);
      await onReinitializeFirebase();
      const config = resolveFirebaseConfig();
      setApiKey(config.options?.apiKey ?? '');
      setProjectId(config.options?.projectId ?? '');
      setAppId(config.options?.appId ?? '');
      setAuthDomain(config.options?.authDomain ?? '');
      setRecaptchaSiteKey(config.recaptchaSiteKey);
      setAppCheckDebugToken(config.appCheckDebugToken);
      setSavedNotice('Cleared browser override; reverted to .env values.');
    } catch (error) {
      setSaveError(error instanceof Error ? error.message : 'Could not reset Firebase.');
    } finally { setSaving(false); }
  };

  return (
    <div
      className={styles.backdrop}
      role="dialog"
      aria-modal="true"
      aria-label="Firebase and Hybrid Diagnostics"
    >
      <div className={styles.dialog}>
        <div className={styles.header}>
          <h2 className={styles.title}>Firebase & Hybrid AI Diagnostics</h2>
          <button
            type="button"
            className={styles.closeBtn}
            onClick={() => setSettingsOpen(false)}
            aria-label="Close settings"
          >
            <X size={16} />
          </button>
        </div>

        <div className={styles.body}>
          <div className={styles.card}>
            <h3 className={styles.cardTitle}>Runtime Capabilities</h3>
            <div className={styles.diagGrid}>
              <div className={styles.diagRow}>
                <span className={styles.diagKey}>On-Device Gemini Nano</span>
                <span className={styles.diagVal}>
                  {deviceCapability.onDeviceStatus}
                </span>
              </div>
              <div className={styles.diagRow}>
                <span className={styles.diagKey}>Firebase SDK</span>
                <span className={styles.diagVal}>
                  {firebaseConfigured ? 'Connected' : 'Missing Config'}
                </span>
              </div>
              <div className={styles.diagRow}>
                <span className={styles.diagKey}>App Check</span>
                <span className={styles.diagVal}>
                  {appCheckActive
                    ? existing.recaptchaSiteKey
                      ? 'reCAPTCHA v3 Initialized'
                      : 'Debug Token Configured'
                    : 'Not Initialized'}
                </span>
              </div>
              <div className={styles.diagRow}>
                <span className={styles.diagKey}>
                  Remote Config ({remoteConfig.source})
                </span>
                <span className={styles.diagVal}>
                  {remoteConfig.cloudFallbackModel} · limit{' '}
                  {remoteConfig.onDeviceCharLimit}
                </span>
              </div>
            </div>
            <p className={styles.hint}>{deviceCapability.browserSummary}</p>
            <label
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: 12,
                padding: '8px 10px',
                borderRadius: 4,
                border: '1px solid var(--border-hairline)',
                background: 'var(--surface-paper)',
                fontSize: '0.8125rem',
                cursor: 'pointer',
              }}
            >
              <span>Simulate unsupported browser (force Cloud fallback test)</span>
              <input
                type="checkbox"
                checked={simulateNoNano}
                onChange={(e) => setSimulateNoNano(e.target.checked)}
              />
            </label>
            <p className={styles.hint}>
              To test on-device Gemini Nano locally in Chrome Desktop (139+): enable{' '}
              <span className={styles.codeLine}>
                chrome://flags/#prompt-api-for-gemini-nano
              </span>{' '}
              and{' '}
              <span className={styles.codeLine}>
                chrome://flags/#optimization-guide-on-device-model
              </span>
              .
            </p>
          </div>

          <form className={styles.card} onSubmit={(e) => void handleSave(e)}>
            <h3 className={styles.cardTitle}>
              Connect Firebase Web Project (or use .env)
            </h3>
            <div className={styles.formGrid}>
              <label className={styles.field}>
                <span className={styles.label}>Project ID *</span>
                <input
                  className={styles.input}
                  value={projectId}
                  onChange={(e) => setProjectId(e.target.value)}
                  placeholder="my-hybrid-ai-app"
                  required
                />
              </label>

              <label className={styles.field}>
                <span className={styles.label}>Web API Key *</span>
                <input
                  className={styles.input}
                  value={apiKey}
                  onChange={(e) => setApiKey(e.target.value)}
                  placeholder="AIzaSy..."
                  required
                />
              </label>

              <label className={`${styles.field} ${styles.fieldFull}`}>
                <span className={styles.label}>App ID *</span>
                <input
                  className={styles.input}
                  value={appId}
                  onChange={(e) => setAppId(e.target.value)}
                  placeholder="1:1234567890:web:abcdef..."
                  required
                />
              </label>

              <label className={styles.field}>
                <span className={styles.label}>Auth Domain</span>
                <input
                  className={styles.input}
                  value={authDomain}
                  onChange={(e) => setAuthDomain(e.target.value)}
                  placeholder="my-app.firebaseapp.com"
                />
              </label>

              <label className={styles.field}>
                <span className={styles.label}>reCAPTCHA v3 Site Key</span>
                <input
                  className={styles.input}
                  value={recaptchaSiteKey}
                  onChange={(e) => setRecaptchaSiteKey(e.target.value)}
                  placeholder="Optional for App Check"
                />
              </label>

              <label className={`${styles.field} ${styles.fieldFull}`}>
                <span className={styles.label}>App Check Debug Token</span>
                <input
                  className={styles.input}
                  value={appCheckDebugToken}
                  onChange={(e) => setAppCheckDebugToken(e.target.value)}
                  placeholder="true or UUID debug token"
                />
              </label>
            </div>

            {savedNotice && <p className={styles.hint}>{savedNotice}</p>}
            {saveError && <p role="alert">{saveError}</p>}

            <div className={styles.footerRow}>
              <button
                type="button"
                className={styles.btn}
                disabled={saving}
                onClick={() => void handleClearOverride()}
              >
                Reset Override
              </button>
              <button type="submit" disabled={saving} className={`${styles.btn} ${styles.btnPrimary}`}>
                <RefreshCw size={12} style={{ marginRight: 6 }} />
                {saving ? 'Connecting…' : 'Save & Connect'}
              </button>
            </div>
          </form>
        </div>
      </div>
    </div>
  );
}
