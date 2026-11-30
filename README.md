# CloakNote — Privacy-First Hybrid AI Workspace

> Built for **#BuildHybridAI 2026** using **Firebase AI Logic** (on-device Gemini Nano in Chrome + Cloud Gemini fallback), **Firebase App Check**, **Firebase Auth**, **Cloud Firestore**, **Firebase Remote Config**, and **Firebase Hosting**.

---

## Why CloakNote?

AI note workspaces usually force a bad tradeoff: either send sensitive notes (API keys, salaries, customer emails, phone numbers) straight to cloud servers, or lose AI completely when offline.

**CloakNote** solves this with **Hybrid Inference**:
1. **Local-First Execution:** Summaries, action items, and note Q&A attempt Chrome's built-in **Gemini Nano** using `ONLY_ON_DEVICE`. The app controls fallback explicitly, so the SDK never receives a raw prompt with permission to silently route it to cloud. `ONLY_ON_DEVICE` rejects cloud-only synthesis and image actions.
2. **Shield Locally → Escalate to Cloud (`ON_DEVICE` → `IN_CLOUD`):** The local shield masks detected secrets, emails, phones, currency figures, and optional Nano-discovered entities. The **complete text prompt**, including titles and questions, is masked before cloud inference, and placeholders are restored locally. The inspector shows the exact outgoing text prompt. Detection is best-effort: it does not guarantee that every sensitive entity is found. Image extraction sends the original image to cloud and is labeled accordingly.
3. **Automatic Universal Fallback:** On browsers without Gemini Nano, `PREFER_ON_DEVICE` falls back through the enabled shield to Cloud Gemini. Long notes retain the requested action and question during escalation. `PREFER_IN_CLOUD` can fall back locally; strict modes never switch execution location. A **Sim No Nano** toggle exercises fallback behavior.
4. **Live Hybrid Telemetry Ledger:** Every AI run inspects `result.response.inferenceSource` (`on_device` vs `in_cloud`), latency in `ms`, and redacted PII count.

---

## Tech Stack

- **Frontend:** React 19, Vite, TypeScript
- **Styling:** CSS Modules + Open Props + Swiss Editorial ("Paper & Ink") design tokens
- **Markdown:** `marked` + `DOMPurify` split-pane editor & live editorial preview
- **Local-First Vault:** TinyBase + IndexedDB persister (`cloaknote_vault_v1`) for private offline notes
- **State:** Zustand
- **PWA / Offline:** `vite-plugin-pwa` (Workbox service worker so the app loads & works offline)
- **Firebase:**
  - `firebase/ai` (`getAI`, `GoogleAIBackend`, `getGenerativeModel`, `InferenceMode`, `InferenceSource`)
  - `firebase/app-check` (`ReCaptchaV3Provider` + debug token support)
  - `firebase/auth` (1-click Anonymous Guest + Google Sign-In)
  - `firebase/firestore` (syncs only notes explicitly placed in the `Synced` vault)
  - `firebase/remote-config` (remotely configures `default_inference_mode`, `cloud_fallback_model`, `on_device_char_limit`, `enable_shield_by_default`)
  - `firebase/hosting` (`firebase.json` + `firestore.rules`)

---

## Storage & Sync Behavior

- Private notes belong to the browser's device workspace and remain available across sign-ins. Cloud-cached notes and pending operations are partitioned by **Firebase project ID + user UID**, and hidden when that account is signed out.
- Creating a synced note or enabling sync requires sign-in. Private drafts are never automatically assigned to a newly signed-in account.
- A persisted queue tracks every dirty note and deletion independently of editor selection. Failed operations remain queued, retry automatically, and show an error. A realtime Firestore listener receives remote updates and reconciles server-confirmed deletions; pending local edits and deletion tombstones are preserved.
- Switching a synced note to local queues removal of the cloud copy. The note displays **Cloud removal pending** until the server acknowledges deletion, then becomes private.
- Existing notes from the older unscoped synced vault are preserved as private drafts during migration. They can be explicitly synced again after sign-in. Existing cloud copies are not removed by this migration.
- IndexedDB read/write failures are displayed in the workspace. In-memory editing remains available, but is not presented as durable storage.
- Runtime Firebase reconfiguration tears down the previous auth/sync subscriptions and app instance. Linking a guest account to Google preserves its UID.
- Firebase services and the settings panel load on demand, keeping local editing independent of the larger SDK bundles.

## Local Setup

Use **Node.js 20.19+ (20.x), 22.12+ (22.x), or 24+**. The dependency lockfile includes patched Firebase Node gRPC and Workbox glob dependencies through npm overrides.

1. **Install dependencies**
   ```bash
   npm ci
   ```

2. **Configure Firebase**
   - Create or open a project in the [Firebase Console](https://console.firebase.google.com/).
   - Enable **Firebase AI Logic** (Gemini Developer API provider).
   - Enable **App Check** (register reCAPTCHA v3 for your domain, and/or register a debug token for local testing).
   - Enable **Authentication** (Anonymous + Google providers) and **Cloud Firestore** (deploy `firestore.rules`).
   - Copy `.env.example` to `.env` and fill in your Firebase Web App credentials (or paste them directly in the app's **Connect Firebase** modal). Clear the App Check debug-token field for a reCAPTCHA production configuration:
     ```bash
     cp .env.example .env
     ```

3. **Optional — Enable On-Device Gemini Nano in Chrome Desktop (139+)**
   Open `chrome://flags` and enable:
   - `chrome://flags/#prompt-api-for-gemini-nano` → **Enabled**
   - `chrome://flags/#optimization-guide-on-device-model` → **Enabled BypassPerfRequirement**

4. **Run locally**
   ```bash
   npm run dev
   ```

5. **Run unit tests & production build**
   ```bash
   npm test
   npm run build
   npm audit
   ```

   Tests cover request-level routing/redaction, account isolation, queued retries and deletions, in-flight edits, IndexedDB persistence, and runtime Firebase reconnection. Firebase calls are mocked and IndexedDB uses `fake-indexeddb`; live Firebase/Nano integration still requires the configured services and a supported browser.

6. **Deploy to Firebase Hosting**
   ```bash
   npx firebase-tools login
   npx firebase-tools deploy
   ```

---

## License

Licensed under the [Apache License 2.0](./LICENSE).
