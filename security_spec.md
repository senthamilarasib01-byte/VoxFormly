# VoxFormly Security Specification (Phase 0 TDD)

## 1. Data Invariants
1. Every document under `/users/{userId}` and its subcollections (`documents`, `analyzedForms`, `applications`, `grievances`, `reminders`, `familyMembers`) contains PII and is readable/writable ONLY by `request.auth.uid == userId` with `request.auth.token.email_verified == true`.
2. `uid` (on `/users/{userId}`) and `ownerId` (on subcollections) MUST equal `request.auth.uid` on create and MUST remain immutable on update.
3. All `createdAt` timestamps MUST equal `request.time` on create and remain immutable on update; `updatedAt` MUST equal `request.time` on both create and update.
4. No unvalidated ghost fields are permitted (`keys().hasOnly(...)` on create, `affectedKeys().hasOnly(...)` on update).
5. All document IDs (`userId`, `docId`, `formId`, `appId`, `grievanceId`, `reminderId`, `memberId`) MUST match `^[a-zA-Z0-9_\\-]+$` and have size <= 128.
6. Every string field is bounded by `.size() <= maxLength`.
7. Once an application reaches terminal status `Approved`, further status modifications are blocked unless a new record is created.

## 2. The "Dirty Dozen" Payloads (Expected: PERMISSION_DENIED)
1. **Unauthenticated read on profile**: `GET /users/user123` with `auth = null`.
2. **Cross-user PII read**: `GET /users/victimUid` as `attackerUid`.
3. **Cross-user list query**: `LIST /users/victimUid/documents` as `attackerUid`.
4. **Identity spoofing on create**: `CREATE /users/attackerUid/documents/doc1` with `ownerId: "victimUid"`.
5. **Unverified email write**: `CREATE /users/user123` with `email_verified: false`.
6. **Ghost field / Shadow update**: `CREATE /users/user123` with extra field `isAdmin: true`.
7. **Timestamp forgery on create**: `CREATE /users/user123/documents/doc1` with client `createdAt: "2020-01-01"`.
8. **Immutable ownerId mutation**: `UPDATE /users/user123/applications/app1` changing `ownerId`.
9. **ID poisoning**: `CREATE /users/user123/documents/${"a".repeat(200)}`.
10. **String size overflow (Denial of Wallet)**: `CREATE /users/user123/documents/doc1` with `name` of 5000 chars.
11. **Invalid enum injection**: `CREATE /users/user123` with `preferredLanguage: "Klingon"`.
12. **Terminal state mutation**: `UPDATE /users/user123/applications/app1` changing `status` when `existing().status == "Approved"`.
