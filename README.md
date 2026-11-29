# CloakNote — Privacy-First Hybrid AI Workspace

> Built for **#BuildHybridAI 2026** using **Firebase AI Logic** (on-device Gemini Nano in Chrome + Cloud Gemini fallback), **Firebase App Check**, **Firebase Auth**, **Cloud Firestore**, **Firebase Remote Config**, and **Firebase Hosting**.

---

## Why CloakNote?

AI note workspaces usually force a bad tradeoff: either send sensitive notes (API keys, salaries, customer emails, phone numbers) straight to cloud servers, or lose AI completely when offline.

**CloakNote** solves this with **Hybrid Inference**:
1. **Local-First Execution (`InferenceMode.PREFER_ON_DEVICE` / `ONLY_ON_DEVICE`):** Summarizes private notes, extracts action items, and runs local PII detection directly on Chrome's built-in **Gemini Nano** — fast, free, offline-capable, and zero cloud egress.
2. **Shield Locally → Escalate to Cloud (`ON_DEVICE` → `IN_CLOUD`):** When deep executive synthesis or long-context reasoning is needed, CloakNote first scrubs secrets, emails, phone numbers, currency figures, and entities locally (`[EMAIL_1]`, `[SECRET_1]`, `[AMOUNT_1]`), sends **only the anonymized prompt** to Cloud Gemini, and restores original values locally in your browser.
3. **Automatic Universal Fallback:** On browsers or devices without Gemini Nano, `PREFER_ON_DEVICE` seamlessly falls back to Cloud Gemini (`response.inferenceSource === 'in_cloud'`), and includes a **Sim No Nano** toggle so reviewers can verify fallback behavior on any machine.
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

## Local Setup

1. **Install dependencies**
   ```bash
   npm install
   ```

2. **Configure Firebase**
   - Create or open a project in the [Firebase Console](https://console.firebase.google.com/).
   - Enable **Firebase AI Logic** (Gemini Developer API provider).
   - Enable **App Check** (register reCAPTCHA v3 for your domain, and/or register a debug token for local testing).
   - Enable **Authentication** (Anonymous + Google providers) and **Cloud Firestore** (deploy `firestore.rules`).
   - Copy `.env.example` to `.env` and fill in your Firebase Web App credentials (or paste them directly in the app's **Connect Firebase** modal):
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
   ```

6. **Deploy to Firebase Hosting**
   ```bash
   npx firebase-tools login
   npx firebase-tools deploy
   ```

---

## License

Licensed under the [Apache License 2.0](./LICENSE).
