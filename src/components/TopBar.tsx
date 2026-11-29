import {
  Cpu,
  FlaskConical,
  LogIn,
  LogOut,
  Settings,
  ShieldCheck,
  Wifi,
  WifiOff,
} from 'lucide-react';
import {
  signInAsGuest,
  signInWithGoogleAccount,
  signOutAccount,
} from '../services/firebaseApp';
import { useAppStore } from '../store/useAppStore';
import styles from './TopBar.module.css';

export function TopBar() {
  const {
    deviceCapability,
    simulateNoNano,
    setSimulateNoNano,
    firebaseConfigured,
    appCheckActive,
    authUser,
    setSettingsOpen,
    setAIError,
  } = useAppStore();

  const nanoReady =
    !simulateNoNano && deviceCapability.onDeviceStatus === 'readily';
  const nanoDownloadable =
    !simulateNoNano && deviceCapability.onDeviceStatus === 'after-download';

  const handleGuestLogin = async () => {
    try {
      await signInAsGuest();
    } catch (err) {
      setAIError(err instanceof Error ? err.message : 'Guest sign-in failed.');
    }
  };

  const handleGoogleLogin = async () => {
    try {
      await signInWithGoogleAccount();
    } catch (err) {
      setAIError(err instanceof Error ? err.message : 'Google sign-in failed.');
    }
  };

  return (
    <header className={styles.topbar}>
      <div className={styles.brandGroup}>
        <span className={styles.brandName}>CloakNote</span>
        <span className={styles.brandTag}>Firebase Hybrid AI</span>
      </div>

      <div className={styles.statusStrip}>
        <span
          className={`${styles.pill} ${
            nanoReady
              ? styles.pillOnDevice
              : nanoDownloadable
                ? styles.pillWarn
                : styles.pillInCloud
          }`}
          title={deviceCapability.browserSummary}
        >
          <Cpu size={13} />
          {simulateNoNano
            ? 'Nano Simulated Off'
            : nanoReady
              ? 'Gemini Nano Ready'
              : nanoDownloadable
                ? 'Nano Downloadable'
                : 'Cloud Fallback Active'}
        </span>

        <span
          className={`${styles.pill} ${
            deviceCapability.online ? '' : styles.pillOffline
          }`}
        >
          {deviceCapability.online ? <Wifi size={13} /> : <WifiOff size={13} />}
          {deviceCapability.online ? 'Online' : 'Offline'}
        </span>

        <span
          className={`${styles.pill} ${
            appCheckActive ? styles.pillOnDevice : styles.pillWarn
          }`}
          title="Firebase App Check status"
        >
          <ShieldCheck size={13} />
          {appCheckActive
            ? 'App Check Active'
            : firebaseConfigured
              ? 'App Check Debug/Optional'
              : 'Needs Firebase Config'}
        </span>
      </div>

      <div className={styles.actions}>
        <button
          type="button"
          className={`${styles.toggleBtn} ${
            simulateNoNano ? styles.toggleBtnActive : ''
          }`}
          onClick={() => setSimulateNoNano(!simulateNoNano)}
          title="Simulate a device without Gemini Nano to test automatic Cloud Gemini fallback"
        >
          <FlaskConical size={13} />
          {simulateNoNano ? 'Fallback Sim: ON' : 'Sim No Nano'}
        </button>

        {firebaseConfigured &&
          (authUser ? (
            <button
              type="button"
              className={styles.iconBtn}
              onClick={() => void signOutAccount()}
              title="Sign out of synced workspace"
            >
              <LogOut size={13} />
              {authUser.isAnonymous
                ? 'Guest'
                : authUser.displayName?.split(' ')[0] || 'Signed In'}
            </button>
          ) : (
            <>
              <button
                type="button"
                className={styles.iconBtn}
                onClick={() => void handleGuestLogin()}
                title="1-click Anonymous Auth for testing Firestore sync"
              >
                <LogIn size={13} />
                Guest
              </button>
              <button
                type="button"
                className={`${styles.iconBtn} ${styles.primaryActionBtn}`}
                onClick={() => void handleGoogleLogin()}
              >
                Google Sync
              </button>
            </>
          ))}

        <button
          type="button"
          className={`${styles.iconBtn} ${
            !firebaseConfigured ? styles.primaryActionBtn : ''
          }`}
          onClick={() => setSettingsOpen(true)}
        >
          <Settings size={13} />
          {firebaseConfigured ? 'Config & Health' : 'Connect Firebase'}
        </button>
      </div>
    </header>
  );
}
