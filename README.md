# UbuntuMind CHW — Offline-First Community Mental Health Platform

An offline-first, low-bandwidth mental health application for Community Health Workers (CHWs) and basic-phone users in Africa, modeled on Community Health Toolkit (CHT) offline-first and JSON SMS-form patterns.

## 1. Core Principles
- **Offline is default**: Screenings, follow-up tasks, referrals, and risk alerts persist locally first (`localStorage` queue + Firestore `persistentLocalCache` + PWA service worker) and work indefinitely without signal.
- **Low-bandwidth hard constraint**: Text-only UI with zero images, zero external fonts, and zero media downloads.
- **Zero-download localized audio**: `src/services/audioPlayback.ts` decodes compressed 8-bit G.711 mu-law offline audio snippets (`src/data/audioSnippets.ts`) into 8 kHz PCM buffers paired with on-device `speechSynthesis` in English, Kiswahili, and Yoruba.
- **Data minimization**: Only pseudonymized client codes, age bands, numeric scores (`0-3`), risk flags, and referral status codes are stored.
- **Non-negotiable risk escalation**: Any PHQ-9 Item 9 > 0 or severe score (`>= 15`) immediately creates a local `RISK_ALERT` task and queues a supervisor SMS.

## 2. Offline & Batched Sync Behavior
1. **Local Persistence (`src/services/offlineStore.ts` & `src/firebase.ts`)**:
   - Every save writes atomically to `localStorage` (`syncQueue` and `smsQueue`) so `Pending uploads` and `Queued SMS alerts` counters remain accurate offline.
   - Firebase Firestore is configured with `persistentLocalCache` and `persistentMultipleTabManager`.
2. **Batched, Compressed Sync (`src/services/syncEngine.ts`)**:
   - Never syncs per keystroke. When connectivity returns or the CHW taps `[Sync Now]`, queued items are batched (max 25/batch), compressed using `CompressionStream('gzip')`, and sent to `POST /api/sync/batch` (and batched into Firestore when signed in).
3. **Supervisor Analytics (`src/components/SupervisorDashboard.tsx` & `GET /api/supervisor/analytics`)**:
   - Aggregates synced screenings, referral conversion rates, and pending risk escalations across multiple CHW codes, caching snapshots locally for offline viewing.

## 3. SMS Gateway Setup (African MNOs)
Compatible with **Africa's Talking**, **Hubtel**, **Infobip**, or direct MNO **SMPP / HTTP** gateways (Safaricom, MTN, Airtel, Vodacom).
1. Configure `SUPERVISOR_PHONE`, `AT_USERNAME`, `AT_API_KEY`, and `SMPP_USER`/`SMPP_PASS` (see `.env.example` and `server/sms/gatewayConfig.sample.json`).
2. Point your SMS provider's inbound webhook to `POST https://<APP_URL>/api/sms/inbound`.
3. CHT-compatible delimited forms (`server/sms/smsFormsConfig.json`):
   - **Screening**: `SCR#<clientCode>#<9_digits_0_to_3>` or `SCR#<clientCode>#G#<7_digits_0_to_3>`
   - **Follow-up**: `FU#<clientCode>#<OK|WORSE|MISSED>#<nextDays>`
   - **Referral**: `REF#<clientCode>#<facilityCode>#<NEW|ATT|MIS|CMP>`
4. **Offline Android GSM Fallback (`android/MainActivity.kt`)**: Queued high-risk alerts invoke `SmsManager.sendTextMessage()` directly over 2G GSM without mobile data. Mobile browsers fall back to `sms:` URIs.

## 4. USSD Gateway Integration Notes
- Example shortcode: `*384*200#` (`server/ussd/ussdStateMachine.json` & `server/ussd/ussdHandler.ts`).
- Point your USSD gateway to `POST https://<APP_URL>/api/ussd` with `sessionId`, `phoneNumber`, and `text`.
- Returns `CON <menu>` or `END <message>` under 160 characters per screen for:
  1. Self-care tips
  2. CHW callback request (routine 48h or urgent crisis)
  3. Weekly SMS reminder opt-in/opt-out (`en`, `sw`, `yo`)
  4. CHW basic-phone parity menu (PHQ-9 screening, follow-up, referral)

## 5. Running & Verifying
```bash
npm run dev
```
- **Security rules**: Please review and customize `firestore.rules` for your catchment governance requirements before broad deployment.
