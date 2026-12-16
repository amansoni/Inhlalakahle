# Inhlalakahle — Offline-First Community Mental Health Platform

An offline-first, low-bandwidth mental health application for Community Health Workers (CHWs) and basic-phone users in Africa, modeled on Community Health Toolkit (CHT) offline-first and JSON SMS-form patterns, with 5-group WHO Community Health Worker Role-Based Access Control (RBAC).

## 1. Core Principles
- **Offline is default**: Screenings, households, follow-up tasks, referrals, supervision reports, and risk alerts persist locally first (`localStorage` queue + Firestore `persistentLocalCache` + PWA service worker) and work indefinitely without signal.
- **Low-bandwidth hard constraint**: Text-only UI with zero images, zero external fonts, and zero media downloads.
- **Zero-download localized audio**: `src/services/audioPlayback.ts` decodes compressed 8-bit G.711 mu-law offline audio snippets (`src/data/audioSnippets.ts`) into 8 kHz PCM buffers paired with on-device `speechSynthesis` in English, Kiswahili, and Yoruba.
- **Data minimization**: Only pseudonymized client codes, age bands, numeric scores (`0-3`), risk flags, and referral status codes are stored.
- **Non-negotiable risk escalation**: Any PHQ-9 Item 9 > 0 or severe score (`>= 15`) immediately creates a `RISK_ALERT` (`PENDING_SUPERVISOR`) and queues a supervisor SMS.

## 2. User Groups, RBAC Configuration & Role Assignment
RBAC definitions live in `src/config/rolesConfig.ts` and `server/rbac/rolesConfig.json`, enforced in both `firestore.rules` and `server.ts` (`server/rbac/rbacMiddleware.ts`):

| Role ID | Group | Connectivity | Visibility Scope |
|---|---|---|---|
| `chw` | Community Health Worker | Offline-first | Own assigned households, patients, screenings, tasks, and referrals only |
| `supervisor` | CHW Supervisor | Offline-capable | Supervised CHWs' data only; reviews alerts, reassigns tasks, confirms referrals, writes supervision reports |
| `specialist` | Mental Health Specialist | Online-required | Confirmed referrals and supervisor-escalated alerts + clinical notes only; no routine screenings |
| `program_manager` | Program Manager / DHO | Online-required | Anonymized district aggregates, staff RBAC assignments, CSV export, program settings; no patient-level entry |
| `patient_sms_ussd` | Patient / Caregiver / Community | SMS/USSD-only | No app login, never in user directory; stateless SMS or USSD session matched automatically to assigned CHW |

### How to Assign a User to Each Group
1. **Via UI (Program Manager)**: Sign in or switch to the **Program Manager / District Health Officer** role, open **District Admin**, and submit the **Assign Staff User Role** form with the staff member's Google email, role (`chw`, `supervisor`, `specialist`, or `program_manager`), and scope (`chwCode` for CHWs, comma-separated `supervisedChws` for Supervisors).
2. **Via API / Firestore**:
   - `POST /api/admin/users` (authenticated as `program_manager`), or create `/users/{uid}` in Firestore matching `firebase-blueprint.json` (`UserAccount`).
   - **Patient / Caregiver exclusion**: Attempting to create a user with role `patient` is rejected by both `firestore.rules` and `/api/admin/users`. Patients interact strictly via SMS (`SCR#...`, `FU#...`, `REF#...`) and USSD (`*384*200#`).

### Offline vs. Online Sync Behavior by Role
- **CHW (`chw`)**: 100% offline-first. Creates households, screenings, follow-up tasks, referrals, and queued SMS alerts locally. When connectivity returns (or `[Sync Now]` is tapped), batched gzip payloads (`<= 25` records) upload to `/api/sync/batch` and Firestore, and any USSD callback tasks or specialist referral outcomes assigned to the CHW's `chwCode` are pulled locally.
- **CHW Supervisor (`supervisor`)**: Offline-capable on tablet or phone. Caches supervised CHWs' caseloads locally, completes supervision reports, reassigns tasks among supervised CHWs, confirms referrals, and escalates high-risk alerts offline; changes batch-sync to the gateway/Firestore when online.
- **Mental Health Specialist (`specialist`)**: Online role. Requires connectivity to pull confirmed referrals and escalated risk alerts, record clinical guidance back to supervisors, and close referral loops (`CLOSED_LOOP` / `MISSED`).
- **Program Manager (`program_manager`)**: Online admin role. Syncs anonymized aggregate dashboards, user assignments, program settings, and anonymized CSV exports.
- **Patient / Caregiver (`patient_sms_ussd`)**: Zero app sync. Inbound SMS screenings and USSD callback requests (`*384*200#`) are matched server-side (`resolveChwForPatientMessage`) to the assigned CHW's caseload and appear in that CHW's task list on their next sync.

## 3. Closed-Loop Role Workflows
1. **Screening -> Escalation**: CHW submits high-risk screening -> `RISK_ALERT` (`PENDING_SUPERVISOR`) + supervisor SMS queued -> Supervisor reviews and escalates (`ESCALATED_SPECIALIST`) -> Specialist sends clinical guidance back -> Alert resolved.
2. **Closed-Loop Referral**: CHW initiates referral (`PENDING_SUPERVISOR`) -> Supervisor confirms (`CONFIRMED_FOR_SPECIALIST`) -> Specialist records outcome/guidance (`CLOSED_LOOP`) -> CHW and Supervisor view closed-loop status.

## 4. SMS & USSD Gateways
- **SMS forms (`server/sms/smsFormsConfig.json`)**: `SCR#<clientCode>#<9_digits>`, `SCR#<clientCode>#G#<7_digits>`, `FU#<clientCode>#<OK|WORSE|MISSED>#<days>`, `REF#<clientCode>#<facilityCode>#<NEW|ATT|MIS|CMP>`.
- **USSD (`*384*200#`, `server/ussd/ussdStateMachine.json`)**: Self-care tips, routine/urgent CHW callback requests (routed directly to assigned CHW's task list), SMS reminder opt-in/out, and CHW basic-phone menu.
- **Offline Android GSM Fallback (`android/MainActivity.kt`)**: Queued high-risk alerts invoke `SmsManager.sendTextMessage()` directly over 2G GSM without mobile data.

## 5. Running Locally
```bash
npm run dev
```
- **Security rules**: Review and customize `firestore.rules` for your district governance policy before broad production rollout.
