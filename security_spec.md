# Security Specification: The Lost & Found Detective

## 1. Data Invariants

1. **Identity Integrity**: Users can only create reports, notifications, or profiles attributed to their own verified `request.auth.uid`.
2. **Prevent Self-Assigned Roles**: Users creating `/users/{userId}` cannot assign `role: 'admin'`; only `'student'` is permitted on self-registration.
3. **PII & Verification Secret Isolation**: Personal contact info, email, phone, hidden identifying marks, and found-item storage locations live exclusively in `/users/{userId}/private/{docId}`, `/lostReports/{reportId}/private/{docId}`, and `/foundReports/{reportId}/private/{docId}`, readable only by the owner or an administrator.
4. **No Self-Approval of Ownership**: Claimants cannot transition a `verificationRequests` document to `approved` or a `recoveryRecords` document to `completed` unilaterally; administrative approval or dual-party confirmation rules apply.
5. **Temporal Integrity**: All `createdAt` and `updatedAt` fields must match `request.time`, and `createdAt` + `reporterId` are immutable after creation.
6. **Verified Email Mandate**: Every write operation requires `request.auth.token.email_verified == true`.
7. **No Blanket List Scraping**: Every `allow list` rule evaluates `resource.data` against `request.auth.uid` or `visibility == 'campus'` (for public non-PII catalogs) or `isAdmin()`.
8. **Size & ID Hardening**: All path IDs match `^[a-zA-Z0-9_\\-]+$` (`<= 128` chars), and every string/array field enforces strict `.size()` bounds.

## 2. The "Dirty Dozen" Adversarial Payloads

1. **Self-Role Escalation**: Student sends `{ uid: callerUid, displayName: "Eve", role: "admin", createdAt: serverTimestamp(), updatedAt: serverTimestamp() }` to `/users/{callerUid}` → **PERMISSION_DENIED**.
2. **Shadow Field Injection**: User sends a valid `lostReports` payload plus an extra ghost key `{ isVerified: true }` → **PERMISSION_DENIED** (`hasOnly` check).
3. **Identity Spoofing on Create**: User A submits a `lostReports` document with `reporterId: "userB"` → **PERMISSION_DENIED**.
4. **Cross-User Private Detail Read**: User A attempts `get` on `/foundReports/{reportId}/private/details` owned by User B → **PERMISSION_DENIED**.
5. **Unverified Email Bypass**: Token has matching admin email but `email_verified: false` → **PERMISSION_DENIED**.
6. **ID Poisoning**: Attacker creates `/lostReports/../../admin_override_1500chars...` → **PERMISSION_DENIED** (`isValidId`).
7. **Terminal State Modification**: Non-admin attempts to edit a `lostReports` item after `status: 'recovered'` → **PERMISSION_DENIED**.
8. **Self-Approval of Verification**: Claimant updates `/verificationRequests/{id}` setting `status: 'approved'` → **PERMISSION_DENIED**.
9. **Client Timestamp Forgery**: Payload passes backdated ISO string or client Date for `createdAt` instead of `request.time` → **PERMISSION_DENIED**.
10. **Immutable Owner Mutation**: Owner updates `lostReports` trying to change `reporterId` or `createdAt` → **PERMISSION_DENIED**.
11. **Oversized Denial-of-Wallet String**: Payload sends a 10,000-character `description` (> 1200 limit) → **PERMISSION_DENIED**.
12. **Blanket Private Collection Scrape**: Non-admin executes collection `list` on `/auditLogs` or `/users/{other}/private` → **PERMISSION_DENIED**.
