# Security Specification & Red-Team Payloads

## Data Invariants
1. Every document under `/chw/{chwUid}/...` is strictly owned by `request.auth.uid == chwUid` with `request.auth.token.email_verified == true`.
2. Client documents never store full names; client identifiers are pseudonymized codes (`2..16` alphanumeric/hyphen chars).
3. Screening answer arrays are strictly bounded (`7 <= ans.size() <= 9`, first element `int` in `0..3`).
4. Terminal states (`tasks.status == 'DONE'`, `referrals.status == 'COMPLETED'`, `sms_alerts.status == 'SENT'`) cannot be reverted by non-admin clients.
5. `createdAt` and `updatedAt` must match `request.time` on creation/update; `ownerId` and `createdAt` are immutable.

## Dirty Dozen Adversarial Payloads (Must Return PERMISSION_DENIED)
1. Unauthenticated read or write to `/chw/uid1/screenings/SCR-1`
2. Cross-tenant read/write where `request.auth.uid != chwUid`
3. Unverified email (`email_verified: false`) writing to `/chw/uid1/screenings/SCR-1`
4. Shadow field injection (`{ ..., "isAdmin": true }`) blocked by `keys().hasOnly(...)`
5. ID poisoning (`screeningId` > 128 chars or containing invalid symbols)
6. Unbounded `ans` array (`ans.size() == 50`) in `ScreeningRecord`
7. Invalid `ans[0]` type (string `"3"` instead of int `0..3`)
8. Overlong SMS body (`body.size() > 160`) in `SmsAlertRecord`
9. Spoofed `ownerId` (`ownerId != request.auth.uid`)
10. Client-forged `createdAt` timestamp (`createdAt != request.time`)
11. Modifying immutable `createdAt` or `clientCode` during `update`
12. Mutating a terminal `DONE` task or `COMPLETED` referral back to `PENDING`
