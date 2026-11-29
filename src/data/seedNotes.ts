import type { NoteRecord } from '../types/cloaknote';

const now = Date.now();

export const SEED_NOTES: NoteRecord[] = [
  {
    id: 'note-incident-vault',
    title: 'Payments Webhook Incident — Postmortem Draft',
    vault: 'local',
    tags: ['incident', 'confidential', 'engineering'],
    createdAt: now - 1000 * 60 * 180,
    updatedAt: now - 1000 * 60 * 24,
    content: `## Summary
At 02:14 UTC, webhook retries spiked to 1,420 req/min after a partner rotated signing keys without updating the staging secret.

## Affected Accounts & Escalation Contacts
- Primary customer contact: priya.menon@northstar-fintech.io (+1 415-890-3341)
- Billing ops lead: marcus.chen@northstar-fintech.io
- Temporary sandbox key found in legacy worker logs: sk-live-94a8f2c1b7e04d9981c3a5e2
- Estimated SLA credit exposure: $14,500

## Raw Investigation Notes
1. Replay queue saturated Redis connection pool at 02:21 UTC.
2. Circuit breaker tripped cleanly once threshold was lowered to 250 errors/min.
3. Need a clean executive root-cause brief and 30-day prevention roadmap without leaking customer emails, phone numbers, or API keys to external cloud logs.`,
  },
  {
    id: 'note-comp-planning',
    title: 'Q1 Engineering Hiring & Budget Allocation',
    vault: 'local',
    tags: ['finance', 'hiring', 'private'],
    createdAt: now - 1000 * 60 * 360,
    updatedAt: now - 1000 * 60 * 95,
    content: `## Headcount Proposal (Local Vault Only)
- Senior Mobile Engineer (Android / Kotlin): target base $178,000 + $25,000 signing bonus
- Staff Security Engineer: target base $212,000
- Recruiter point of contact: talent-confidential@meridianlabs.dev
- Legal review contact: (212) 555-0194

## Open Questions
- Should we delay the Staff Security hire until Q2 to keep burn under $95,000/mo?
- Need concise pros/cons and board-ready tradeoffs summarized.`,
  },
  {
    id: 'note-launch-synced',
    title: 'Hybrid AI Launch Checklist (Synced Workspace)',
    vault: 'synced',
    tags: ['launch', 'firebase', 'product'],
    createdAt: now - 1000 * 60 * 520,
    updatedAt: now - 1000 * 60 * 12,
    content: `## Release Gate
- [x] Verify Firebase App Check debug token for local QA and production reCAPTCHA v3
- [x] Confirm \`InferenceMode.PREFER_ON_DEVICE\` routes locally on Chrome Desktop 139+
- [ ] Test automatic Cloud Gemini fallback on Safari / mobile browsers
- [ ] Validate Remote Config flag \`on_device_char_limit\` live update
- [ ] Record 3-minute walkthrough showing offline on-device execution + PII-shielded cloud escalation`,
  },
];
