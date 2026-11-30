import { Cpu, LogOut, Settings, WifiOff } from 'lucide-react';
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
    firebaseConfigured,
    authUser,
    setSettingsOpen,
    setAIError,
  } = useAppStore();

  const nanoReady =
    !simulateNoNano && deviceCapability.onDeviceStatus === 'readily';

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
        <span className={styles.brandTag}>Hybrid AI</span>
      </div>

      <div className={styles.statusStrip}>
        <span
          className={`${styles.pill} ${
            nanoReady ? styles.pillOnDevice : styles.pillInCloud
          }`}
          title={deviceCapability.browserSummary}
        >
          <Cpu size={13} />
          {simulateNoNano
            ? 'Fallback Test Mode'
            : nanoReady
              ? 'On-Device Nano Ready'
              : 'Cloud Fallback Active'}
        </span>

        {!deviceCapability.online && (
          <span className={`${styles.pill} ${styles.pillOffline}`}>
            <WifiOff size={13} />
            Offline
          </span>
        )}
      </div>

      <div className={styles.actions}>
        {firebaseConfigured &&
          (authUser ? (
            <button
              type="button"
              className={styles.iconBtn}
              onClick={() => void signOutAccount()}
              title="Sign out"
            >
              <LogOut size={13} />
              {authUser.isAnonymous
                ? 'Guest'
                : authUser.displayName?.split(' ')[0] || 'Account'}
            </button>
          ) : (
            <>
              <button
                type="button"
                className={styles.toggleBtn}
                onClick={() => void handleGuestLogin()}
                title="Try Firestore sync as a guest"
              >
                Guest
              </button>
              <button
                type="button"
                className={`${styles.iconBtn} ${styles.primaryActionBtn}`}
                onClick={() => void handleGoogleLogin()}
              >
                Sign in
              </button>
            </>
          ))}

        <button
          type="button"
          className={styles.iconBtn}
          onClick={() => setSettingsOpen(true)}
        >
          <Settings size={13} />
          {firebaseConfigured ? 'Settings' : 'Connect Firebase'}
        </button>
      </div>
    </header>
  );
}
