# Elite CV — Security Specification (Phase 0)

## 1. Data Invariants
1. **Single Admin Lock**: At most ONE admin account may ever register via `/adminConfig/status` and `/admins/{uid}`. Once `adminConfig/status` exists, all future creates/updates/deletes to `adminConfig` and `admins` are rejected.
2. **Admin-Only Configuration**: Only `isAdmin()` can write to `/settings/home`, `/offers/{offerId}`, and `/templates/{templateId}`.
3. **Private Link Isolation**: Non-admins can NEVER `list` `/privateLinks`. A client can only `get` a `/privateLinks/{token}` document by knowing its exact high-entropy token (`>= 24` chars).
4. **Strict Unlock Gate**: Clients can NEVER transition `privateLinks/{token}.status` from `'locked'` to `'unlocked'`. Only `isAdmin()` can unlock or re-lock a private link.
5. **Protected Unlocked Files**: `/privateLinks/{token}/unlockedFiles/{fileType}` can ONLY be read when `isAdmin()` OR the parent `privateLinks/{token}.status == 'unlocked'`.
6. **Client CV Isolation**: A signed-in client can only read, list, create, update, or delete their own `/userCvs/{cvId}` where `userId == request.auth.uid`.
7. **Atomic Order Unlock**: A client can only transition `userCvs/{cvId}.status` to `'unlocked'` if a matching `/orders/{orderId}` document exists in the same atomic batch (`existsAfter`).
8. **Temporal Integrity & Strict Keys**: Every write validates `createdAt == request.time` / `updatedAt == request.time`, strict `keys().hasAll(...)` / `keys().hasOnly(...)`, and string `.size()` bounds.

## 2. The "Dirty Dozen" Payloads
1. **Second Admin Registration Attack**: Authenticated attacker sends `create` on `/admins/attackerUid` after `/adminConfig/status` exists -> `PERMISSION_DENIED`.
2. **Admin Status Tamper**: Attacker sends `update` or `delete` on `/adminConfig/status` -> `PERMISSION_DENIED`.
3. **Private Link Listing Scrape**: Unauthenticated or client user sends `list` query on `/privateLinks` -> `PERMISSION_DENIED`.
4. **Client Self-Unlock Private Link**: Client sends `update` on `/privateLinks/{token}` changing `status` to `'unlocked'` -> `PERMISSION_DENIED`.
5. **Locked File Exfiltration**: Client sends `get` on `/privateLinks/{token}/unlockedFiles/pdf` while `status == 'locked'` -> `PERMISSION_DENIED`.
6. **Unlocked Client Field Overwrite**: Client edits `priceLabel` or `clientName` on an unlocked `/privateLinks/{token}` -> `PERMISSION_DENIED`.
7. **Cross-User CV Read**: User A sends `get` or `list` on User B's `/userCvs/{cvB}` -> `PERMISSION_DENIED`.
8. **User CV Spoofed Owner**: User A sends `create` on `/userCvs/{cvId}` with `userId: "userB"` -> `PERMISSION_DENIED`.
9. **User CV Free Unlock**: User A sends `update` on `/userCvs/{cvId}` setting `status: "unlocked"` without an atomic `/orders` document -> `PERMISSION_DENIED`.
10. **Shadow Ghost Field Injection**: User sends `create` on `/userCvs/{cvId}` with extra field `isAdmin: true` -> `PERMISSION_DENIED`.
11. **ID Poisoning**: Attacker requests `/privateLinks/short` (`< 24` chars) or `/offers/../../evil` -> `PERMISSION_DENIED`.
12. **Client Timestamp Forgery**: User sends `create` with backdated `createdAt` instead of `request.time` -> `PERMISSION_DENIED`.
