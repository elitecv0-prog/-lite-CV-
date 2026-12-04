# Elite CV — Security Specification (Phase 0)

## 1. Data Invariants
1. **Single Admin Lock**: Only the verified administrator (`elitecv0@gmail.com`, `email_verified == true`) can update `/settings/*`, `/offers/*`, `/templates/*`, create/revoke/expire/delete `/privateLinks/*`, or add/remove adaptation quotas (`adaptationsRemaining`, `rechargesUsed`, `unlimitedAdaptations`).
2. **Private Link Isolation & Revocation/Expiration**: Unauthenticated clients can NEVER `list` `/privateLinks`. Signed-in users can only `list` `/privateLinks` where `ownerUid == request.auth.uid`. Single-document `get` on `/privateLinks/{token}` is blocked once `revoked == true` or `expiresAt <= request.time` (except for `isAdmin()`).
3. **Strict Unlock Gate**: Clients can NEVER transition `privateLinks/{token}.status` or `userCvs/{cvId}.status` from `'locked'` to `'unlocked'`. Only `isAdmin()` can unlock or re-lock a CV.
4. **Protected Unlocked Files**: `/privateLinks/{token}/unlockedFiles/{fileType}` can ONLY be read when `isAdmin()` OR the parent `privateLinks/{token}` is `status == 'unlocked'` AND neither revoked nor expired.
5. **Owner Binding Integrity (`ownerUid`)**: A signed-in user can bind `ownerUid` on an active `/privateLinks/{token}` ONLY when `ownerUid` is unset/empty and ONLY to `request.auth.uid`, without altering `status`, quotas, or revocation/expiration fields. Account deletion allows clearing `ownerUid` only by its current owner.
6. **Client Data Isolation ("Mon espace")**: A signed-in client can only read, list, create, update, or delete their own `/userCvs/{cvId}`, `/users/{userId}/adaptedOffers/{offerId}`, `/users/{userId}/interviewSessions/{sessionId}`, and `/orders/{orderId}` where `userId == request.auth.uid`.
7. **Quota Integrity (Zero Self-Recharge)**: Clients can NEVER increase `adaptationsRemaining`, reset/lower `rechargesUsed`, or set `unlimitedAdaptations: true` on either `userCvs` or `privateLinks`.
8. **Temporal Integrity & Strict Keys**: Every write validates `createdAt == request.time` / `updatedAt == request.time`, strict `keys().hasAll(...)` / `keys().hasOnly(...)`, and string `.size()` bounds.
9. **Public Counter Integrity & PII Isolation**: `/stats/public` is public read-only (`get` only, `list` denied) and writable strictly by `isAdmin()`. `/clients/{clientId}` contains client PII (name, email, model, unlock date) and is strictly admin-only (`get`, `list`, `write`). Only `isAdmin()` can set `countedInStats: true`.

## 2. The "Dirty Dozen" Payloads
1. **Admin Adaptation Settings Tamper**: Non-admin sends `update` on `/settings/adaptations` to raise `includedAdaptations` to `99` -> `PERMISSION_DENIED`.
2. **Client Self-Add Adaptations on Private Link**: Client sends `update` on unlocked `/privateLinks/{token}` increasing `adaptationsRemaining` -> `PERMISSION_DENIED`.
3. **Client Self-Add Adaptations on User CV**: Owner sends `update` on `/userCvs/{cvId}` increasing `adaptationsRemaining` -> `PERMISSION_DENIED`.
4. **Client Self-Unlimited Escalation**: Client sets `unlimitedAdaptations: true` on `/userCvs/{cvId}` or `/privateLinks/{token}` -> `PERMISSION_DENIED`.
5. **Client Self-Recharge Reset**: Client resets `rechargesUsed: 0` -> `PERMISSION_DENIED`.
6. **Inflated Initial Quota on Create**: User creates `/userCvs/{cvId}` with `adaptationsRemaining: 50` -> `PERMISSION_DENIED`.
7. **Forged Admin Log Entry**: Client writes `/userCvs/{cvId}/adaptationLogs/{logId}` with `action: "admin_add"` -> `PERMISSION_DENIED`.
8. **Private Link Listing Scrape**: Non-admin queries `/privateLinks` without `ownerUid == auth.uid` -> `PERMISSION_DENIED`.
9. **Client Self-Unlock Private Link**: Client sends `update` on `/privateLinks/{token}` changing `status` to `'unlocked'` -> `PERMISSION_DENIED`.
10. **Revoked or Expired Link Access**: Visitor attempts `get` on revoked or expired `/privateLinks/{token}` or `/unlockedFiles/pdf` -> `PERMISSION_DENIED`.
11. **Owner Hijack Attempt**: Attacker attempts to overwrite an existing `ownerUid` on `/privateLinks/{token}` -> `PERMISSION_DENIED`.
12. **Cross-User Client Space Read**: User B attempts `get`/`list` on `/users/userA/adaptedOffers` or `/users/userA/interviewSessions` -> `PERMISSION_DENIED`.
