# Security Architecture & Verification Report

**Application:** The Lost & Found Detective (`https://github.com/dheeraj276-K/promptwar-3` · `https://promptwar-3.vercel.app/`)

---

## 1. Defense-in-Depth Controls

| Layer                        | Security Control                                                                                                                 | Implementation                                                                    | Verification                                                                      |
| :--------------------------- | :------------------------------------------------------------------------------------------------------------------------------- | :-------------------------------------------------------------------------------- | :-------------------------------------------------------------------------------- |
| **API AuthN**                | Firebase RS256 ID-token signature, issuer, audience, expiry & `email_verified` verification before rate limiting                 | `server/security.ts` (`requireFirebaseAuth`, `verifyFirebaseIdToken`)             | `server/api.test.ts` (401/403 enforcement suite)                                  |
| **CORS & Headers**           | Strict allowlist (`APP_URL`, `VERCEL_URL`, `ALLOWED_ORIGINS`, `localhost:3000`) + same-origin `Host` validation + Helmet headers | `server/security.ts` (`createStrictCorsMiddleware`, `createHelmetMiddleware`)     | `server/api.test.ts` (allows valid/same-origin, blocks cross-origin with `403`)   |
| **Rate Limiting**            | Global IP (`120 req/min`) & per-UID AI (`25 req/min`) limits via Upstash Redis REST pipeline + sliding-window memory fallback    | `server/security.ts` (`createRateLimiter`)                                        | `server/api.test.ts` (Upstash 429, fallback recovery, UID isolation)              |
| **Payload Hygiene**          | Per-route body caps (`6mb` images, `100kb` text), recursive prototype-pollution rejection (`400`), schema & magic-byte checks    | `server/app.ts`, `server/security.ts`, `src/services/apiClient.ts`                | `server/api.test.ts`, `src/utils/agents.test.ts`                                  |
| **RBAC & No Allowlists**     | Hardcoded admin emails removed; `isAdmin()` enforces `emailVerified` + custom claim `admin === true` or `/admins/{uid}`          | `firestore.rules`, `src/utils/authHelpers.ts`, `src/services/firestoreService.ts` | `src/utils/authHelpers.test.ts`, `firestore.rules.test.ts` (`npm run test:rules`) |
| **Private Intake Isolation** | Contact prefs, storage lockers, and `hiddenCharacteristics` isolated in `/private/details` subcollection; claimant intake sealed | `firestore.rules`, `src/components/VerificationModal.tsx`                         | `firestore.rules.test.ts` (9/9 Emulator tests)                                    |
| **Cloud Storage**            | Email-verified `get`, `allow list: if false`, filename regex `^[a-zA-Z0-9._\-]{1,100}$`, `<= 5 MB`, JPEG/PNG/WebP                | `storage.rules`                                                                   | `firestore.rules.test.ts`                                                         |
| **XSS / Prompt Hygiene**     | React JSX escaping, `sanitizeSafeImageSrc` on rendered photos, prompt-delimiter sanitization (`sanitizeForPrompt`)               | `src/components/SmartImage.tsx`, `src/utils/validation.ts`                        | `src/utils/agents.test.ts`                                                        |

---

## 2. Hardcoded Admin Removal & Role Governance

- Removed hardcoded admin email allowlists from `firestore.rules`, `src/services/firestoreService.ts`, `src/data/demoSeed.ts`, and `scripts/setAdminClaim.ts`.
- `resolveAuthorizedUserRole()` grants `'admin'` strictly when `user.emailVerified === true` AND either Firebase ID-token custom claims contain `admin: true` or the authenticated user has a readable `/admins/{uid}` membership document.
- `scripts/setAdminClaim.ts` requires explicit `FIREBASE_SERVICE_ACCOUNT_PATH` / Google Application Default Credentials + target UID with no hardcoded fallback emails.

---

## 3. Live Firestore Emulator Security Coverage (`npm run test:rules`)

All rules assertions execute against the live Firebase Local Emulator Suite via `@firebase/rules-unit-testing`:

1. Unauthenticated callers are denied read/write access to all collections, reports, matches, verifications, recoveries, notifications, and audit logs.
2. Users with `email_verified: false` are denied writes across reports, users, and verifications.
3. Cross-user private PII isolation (`users/{uid}`, `{type}Reports/{id}/private/details`) blocks unauthorized students while permitting owner & admin reads.
4. Non-owners are denied updates/deletes on another student's reports and `matches` creation/updates enforcing `get()` relational integrity.
5. Privilege escalation attempts (`role: 'admin'`, `/admins/{uid}` self-writes, claimant self-approval on `verificationRequests`, forged `auditLogs` actions, third-party notification spam, and unilateral `recovery` completion) are denied.
6. Custom-claim (`admin: true`) and `/admins/{uid}` administrators can review claims, issue recoveries, moderate statuses, and append immutable `auditLogs`, while rejecting malformed/oversized payloads.

---

## 4. Production Secret & Deployment Checklist

- Secrets (`GEMINI_API_KEY`, `GOOGLE_MAPS_SERVER_API_KEY`, `UPSTASH_REDIS_REST_TOKEN`) are never exposed to the client Vite bundle and are documented only as placeholders in `.env.example`.
- Client-side `VITE_GOOGLE_MAPS_API_KEY` must remain HTTP-referrer restricted (`https://promptwar-3.vercel.app/*`, `http://localhost:3000/*`) in Google Cloud Console.
- Run `npm audit --audit-level=high` (`0 vulnerabilities`) before shipping and ensure `firestore.rules` + `storage.rules` are deployed to Firebase Project `elemental-pixel-4c43l`.
