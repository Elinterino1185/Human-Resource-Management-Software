# Security Specification — Online Serial Number Licensing

## 1. Data Invariants
1. **Unique Secret Serial Key ID**: Every document in `/serial_keys/{serialId}` MUST have document ID and `code` strictly matching `^PRG-[A-Z0-9]{4}-[A-Z0-9]{4}-[A-Z0-9]{4}$` (18 chars).
2. **School Name & School ID Binding**:
   - Every newly created serial key MUST bind a non-empty `schoolName` (1..150 chars) and `schoolId` (1..30 chars, strictly matching `^[A-Za-z0-9\-]+$`).
   - Installer activation (`isOneTimeInstallerActivation`) requires the existing document to already contain non-empty `schoolName` and `schoolId`, and BOTH fields are strictly immutable during non-admin activation (`incoming().schoolName == existing().schoolName && incoming().schoolId == existing().schoolId`).
   - Note: `schoolName` and `schoolId` remain optional in `isValidSerialKey` only so admins can still revoke, reactivate, or delete legacy keys issued before school binding was introduced.
3. **One-Time Activation State Machine**:
   - Newly generated keys MUST start with `status: 'available'`, `activationCount: 0`, `usedMachine: ''`, and `createdBy == request.auth.uid`.
   - Unauthenticated installer activation (`isOneTimeInstallerActivation`) is permitted ONLY when `existing().status == 'available'` and MUST transition to `incoming().status == 'used'` while incrementing `activationCount` by `+1` and setting `usedAt = request.time`, `updatedAt = request.time`.
   - Once `status` is `'used'` or `'revoked'`, non-admin clients can NEVER mutate, reactivate, or reuse the key.
4. **Admin-Only Generation, Listing & Reactivation**:
   - Only the verified owner (`lino.interino3rd@gmail.com`, `email_verified == true`) or an entry in `/admins/{uid}` can `list`, `create`, `delete`, update school binding metadata, or `reactivate` (`'used' -> 'available'`) serial keys.
5. **No PII in License Collection**: `/serial_keys` stores zero emails, phone numbers, or personal names.
6. **Immutable Audit Fields**: `code`, `createdBy`, and `createdAt` can never be changed after creation; `createdAt`, `updatedAt`, and `usedAt` must equal server `request.time`.

## 2. Adversarial Payloads ("Dirty Dozen")
1. **Collection Enumeration (`list`)**: Unauthenticated or non-admin user attempts `GET /serial_keys` list query -> `PERMISSION_DENIED`.
2. **Double Activation Replay**: Installer attempts to activate an already `'used'` serial key -> `PERMISSION_DENIED` (`existing().status != 'available'`).
3. **Self-Reactivation Spoof**: Non-admin attempts `PATCH /serial_keys/{id}` setting `status: 'available'` -> `PERMISSION_DENIED`.
4. **Revoked Key Bypass**: Installer attempts to activate a `'revoked'` key -> `PERMISSION_DENIED`.
5. **Unauthorized Key Minting**: Non-admin user attempts `create` on `/serial_keys/PRG-AAAA-BBBB-CCCC` -> `PERMISSION_DENIED`.
6. **Missing School Binding on Create**: Admin attempts `create` with empty or missing `schoolName` or `schoolId` -> `PERMISSION_DENIED`.
7. **School Binding Hijack on Activation**: Installer tries to overwrite `schoolName` or `schoolId` during activation -> `PERMISSION_DENIED` (not in `affectedKeys().hasOnly(...)` and immutable check fails).
8. **Legacy Unbound Key Activation Bypass**: Installer attempts to activate a key missing `schoolName` or `schoolId` -> `PERMISSION_DENIED`.
9. **Shadow Field Injection**: Payload adds `isFree: true` or `unlimited: true` -> `PERMISSION_DENIED` (`hasOnly` rejects unknown keys).
10. **ID Poisoning & Invalid School ID**: Document ID `../../admin` or `schoolId: "301982; DROP"` -> `PERMISSION_DENIED` (`isValidSerialId` / `matches('^[A-Za-z0-9\\-]+$')` rejects).
11. **Counter Tampering & Client Clock Forgery**: Installer sets `activationCount: 0` or forged past timestamp for `usedAt`/`updatedAt` -> `PERMISSION_DENIED`.
12. **Unverified Admin Email Spoof & Size Exhaustion**: `email_verified: false` admin attempt or `schoolName` > 150 chars / `usedMachine` > 80 chars -> `PERMISSION_DENIED`.

## 3. Cloud Backup Invariants & Adversarial Payloads (`/cloud_backups` & `/chunks`)
### Invariants
1. **Strict Admin-Only PII Isolation**: SQLite backups contain employee PII and credential hashes. Every operation (`get`, `list`, `create`, `update`, `delete`) on `/cloud_backups/{backupId}` and `/cloud_backups/{backupId}/chunks/{chunkId}` requires `isAdmin()` (`email_verified == true` AND verified owner email or `/admins/{uid}`).
2. **Atomic Parent-Child Master Gate**: Every chunk operation verifies parent backup existence (`exists(...)` on read/delete, `existsAfter(...)` on create so atomic `writeBatch` writes succeed cleanly without orphaned chunks).
3. **Immutable Chunk Integrity**: Chunks are write-once (`allow update: if false;`), strictly capped at `<= 520000` chars base64 (`^[A-Za-z0-9+/=]+$`), `index` in `0..39`, and `chunkId` matching `^chunk-[0-9]{3}$`.
4. **Checksum & Timestamp Integrity**: Parent metadata requires 64-char lowercase hex `sha256`, `ownerUid == request.auth.uid`, and server `request.time` timestamps (`createdAt` immutable after creation).

### Adversarial Checks
1. Unauthenticated or non-admin `get`/`list` on `/cloud_backups` -> `PERMISSION_DENIED`.
2. Spoofed admin email with `email_verified: false` -> `PERMISSION_DENIED`.
3. Orphaned chunk create with non-existent parent `backupId` -> `PERMISSION_DENIED` (`existsAfter` fails).
4. Oversized chunk (`> 520000` chars) or invalid base64 payload -> `PERMISSION_DENIED`.
5. Chunk mutation (`update`) after write -> `PERMISSION_DENIED`.
6. Shadow field injection (`public: true`) on backup meta or chunk -> `PERMISSION_DENIED` (`hasOnly`).
7. Invalid `backupId` (`../etc`, `> 64` chars) or `chunkId` (`chunk-9999`) -> `PERMISSION_DENIED`.
8. `ownerUid` mismatch or forged `createdAt`/`updatedAt` client timestamp -> `PERMISSION_DENIED`.
9. Tampering with `sha256`, `rawSizeBytes`, `encoding`, or `chunkCount` via `update` -> `PERMISSION_DENIED` (`affectedKeys().hasOnly(['note', 'updatedAt'])`).
10. `chunkCount > 40` resource exhaustion attempt -> `PERMISSION_DENIED`.
11. `rawSizeBytes > 26214400` (25 MiB) or `< 100` bytes -> `PERMISSION_DENIED`.
12. Invalid `encoding` enum (e.g., `'exec-js'`) -> `PERMISSION_DENIED`.

