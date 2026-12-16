# Security Specification & RBAC Red-Team Payloads

## Role-Based Data Invariants (WHO CHW Model)
1. **CHW (`chw`)**: Can create and read only records matching their own `chwCode` (`households`, `screenings`, `tasks`, `referrals`). Cannot read other CHWs' records, supervision reports, or program settings.
2. **CHW Supervisor (`supervisor`)**: Can read `households`, `screenings`, `tasks`, `referrals` ONLY where `chwCode in supervisedChws`. Can reassign `chwCode` on tasks, escalate `escalationStage` to `ESCALATED_SPECIALIST`, confirm referrals (`PENDING_SUPERVISOR` -> `CONFIRMED_FOR_SPECIALIST`), and create `supervision_reports`. Cannot manage `/users` or `/program_settings`.
3. **Mental Health Specialist (`specialist`)**: Cannot read routine `screenings` or `households`. Can read and update ONLY tasks with `escalationStage == 'ESCALATED_SPECIALIST'` or `type == 'REFERRAL_REVIEW'` and referrals with `status in ['CONFIRMED_FOR_SPECIALIST', 'CLOSED_LOOP', 'MISSED']`.
4. **Program Manager (`program_manager`)**: Can read/write `/users` (role assignments, strictly blocking `'patient'` role) and `/program_settings`, and read `supervision_reports`. Does not enter patient-level screening data (`screenings` create denied).
5. **Patient / Caregiver (SMS/USSD-only)**: Zero Firebase Auth account and zero Firestore access. Never appears in `/users`.

## Dirty Dozen Adversarial Payloads (Must Return PERMISSION_DENIED)
1. Unauthenticated read/write to any collection (`/users`, `/screenings`, `/tasks`, `/referrals`)
2. CHW reading a screening or task where `resource.data.chw != userDoc.chwCode`
3. CHW attempting to self-promote `/users/{uid}.role` to `'program_manager'` or `'supervisor'`
4. Supervisor reading a screening for a CHW not listed in `userDoc.supervisedChws`
5. Supervisor attempting to write `/users/{uid}` or `/program_settings/default`
6. Specialist attempting to create a routine screening in `/screenings`
7. Specialist attempting to read an unreferred/unescalated task (`escalationStage == 'NONE'`)
8. Program Manager attempting to create a patient screening in `/screenings`
9. Any user attempting to create a `/users/{uid}` document with `role == 'patient'`
10. CHW attempting to jump a referral directly from `PENDING_SUPERVISOR` to `CLOSED_LOOP`
11. Modifying immutable fields (`ownerId`, `createdAt`) on update
12. Injecting shadow keys (`isVerified: true`) into any document write
