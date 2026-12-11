# Security Summary

This audit reviewed authentication boundaries, role-based access control, multi-instance API throttling, cloud storage & Firestore rules, client-side image rendering, model configuration, and ownership verification isolation across **The Lost & Found Detective** (`https://github.com/dheeraj276-K/promptwar-3` · `https://promptwar-3.vercel.app/`). All identified gaps were remediated and verified with automated unit, HTTP integration, live Firebase Firestore Emulator, accessibility, and E2E tests, alongside `npm audit --audit-level=high` reporting zero vulnerabilities.

## Key Safeguards Applied

1. **Authenticated Quota Isolation, Helmet & Custom/Upstash Rate Limiting (`server/security.ts`, `server/app.ts`)**
   - Protected agent and geocoding routes execute Firebase RS256 ID-token verification **before** applying AI endpoint throttling, keying quota buckets by verified `uid` instead of shared IP addresses so unauthenticated traffic cannot exhaust signed-in users' quotas.
   - `createRateLimiter` (`server/security.ts`) implements a sliding-window counter with `X-RateLimit-*` and `Retry-After` headers, paired with an optional distributed Upstash Redis REST pipeline backend (`UPSTASH_REDIS_REST_URL` and `UPSTASH_REDIS_REST_TOKEN`) and automatic in-memory fallback.
   - `createHelmetMiddleware` and `createStrictCorsMiddleware` enforce security headers, strict origin allowlisting plus same-origin HTTP/HTTPS `Host` header validation (`isSameOriginRequest`), prototype-pollution rejection (`400`), and bounded payload size limits (`6mb` for photo uploads, `100kb` for text endpoints).
2. **Hardcoded Admin Removal & Live-Emulator-Verified Rules (`firestore.rules`, `storage.rules`, `src/utils/authHelpers.ts`)**
   - Eliminated hardcoded admin email strings across `firestore.rules`, `src/services/firestoreService.ts`, `src/data/demoSeed.ts`, and `scripts/setAdminClaim.ts`; admin role authorization requires `emailVerified` plus Firebase custom claims (`admin === true`) or explicit `/admins/{uid}` directory membership (`resolveAuthorizedUserRole`).
   - `firestore.rules` enforces default-deny catch-all, isolated `/private/details` subcollections, relational integrity `get()` checks on `matches` and `verificationRequests`, restricted student `auditLogs` action allowlists, and claimant self-approval blocks—verified against a live Firestore Emulator in `firestore.rules.test.ts` (`9/9`).
   - `storage.rules` enforces `allow get: if request.auth != null && request.auth.token.email_verified == true`, blocks directory listing (`allow list: if false;`), and validates uploaded filenames (`^[a-zA-Z0-9._\-]{1,100}$`), 5 MB size caps, and JPEG/PNG/WebP MIME types.
3. **Supported Gemini Model Configuration & Error Hygiene (`server/geminiClient.ts`, `server/app.ts`)**
   - Standardized the active model ID on `gemini-2.5-flash` (supporting `gemini-2.5-pro` and `gemini-2.5-flash-lite` overrides while rejecting legacy/invalid IDs like `gemini-1.5-*`, `gemini-2.0-*`, and `gemini-4-hydrogen`).
   - `sanitizePublicApiError` strips internal stack traces or upstream host details from HTTP error payloads while preserving clear `400`, `429`, `502`, and `503` guidance.
4. **Client Image Source Sanitization & Isolated Admin Verification (`src/services/apiClient.ts`, `src/components/SmartImage.tsx`, `src/components/VerificationModal.tsx`)**
   - `sanitizeSafeImageSrc` validates rendered `<img src>` values, permitting only `https://`, local bundled `/src/assets/...` images, or strictly matched base64 JPEG/PNG/WebP data URIs while rejecting unsafe schemes and SVG payloads.
   - `VerificationModal` seals claimant intake scores (`deterministicScore: 0`, `recommendation: 'manual_review'`, `status: 'under_admin_review'`) when private found-report details are hidden, while computing a live **Isolated Private-Intake Alignment** check only for authorized administrators and finders.

---

## PoC Verification

### 1. Per-UID Quota Isolation, Auth-Before-Throttle & Strict CORS

- **Code Trace**: `server/app.ts` orders `requireFirebaseAuth` ahead of `aiRateLimiter` on `/api/agents/image-detective`, `/api/agents/semantic-match`, `/api/agents/verify-ownership`, and `/api/geocode`. `createStrictCorsMiddleware` (`server/security.ts`) permits explicit configured origins and strict `isSameOriginRequest(origin, host)` requests while blocking cross-origin spoofs (`403`).
- **Verification**: Verified in `server/api.test.ts`: an unauthenticated POST to `/api/agents/verify-ownership` immediately receives `401` without decrementing a signed-in user's quota; User A exhausting `aiMaxRequests: 1` receives `429`, while User B on the same loopback IP still receives `200`; `Origin: https://untrusted-origin.example` and `Origin: http://evil.localhost:3000` return `403`.

### 2. Distributed Upstash Redis REST Rate Limiter & Fallback

- **Code Trace**: `server/security.ts` (`createRateLimiter` / `incrementUpstashBucket`) executes a 3-command Redis REST pipeline (`INCR`, `PEXPIRE NX`, `PTTL`) under a `1200ms` abort controller timeout and returns `429` with `Retry-After` on threshold breach.
- **Verification**: Verified in `server/api.test.ts` (`Distributed Upstash Redis rate limiter tracks across counts, blocks 429, and falls back gracefully on Redis errors`): confirmed `X-RateLimit-Remaining` decrements across requests, `429` + `Retry-After: 45` fires when limit is exceeded, and simulated `503` Redis outages fail over cleanly to in-memory limiting (`200`).

### 3. Live Firebase Firestore Emulator Authorization & Privilege Escalation Tests

- **Code Trace**: `firestore.rules` enforces `isAdmin()`, `emailVerified`, `/private/details` ownership isolation, and `verificationRequests` relational integrity.
- **Verification**: Executed `npm run test:rules` (`firebase emulators:exec --only firestore --project demo-lost-and-found`) across 9 real `@firebase/rules-unit-testing` suites verifying unauthenticated denial, unverified-email write denial, cross-user PII protection, user modification denial, `role: 'admin'` / `/admins/{uid}` escalation blocks, claimant self-approval blocks, immutable `auditLogs`, and custom-claim / directory admin operations (`9/9` passed).

### 4. Supported Gemini Model Validation, Vercel ESM Handler & Sealed Claimant Intake

- **Code Trace**: `server/geminiClient.ts` validates `GEMINI_MODEL` against supported `gemini-2.5-*` models; `api/index.ts` exports a wrapped Vercel Node ESM handler using explicit `.js` specifiers across server modules; `src/components/VerificationModal.tsx` computes `adminPrivateEval` strictly when `isAdmin || foundReport?.reporterId === currentUid`.
- **Verification**: Verified in `server/api.test.ts` (`vercelHandler` handles `/api/health` -> `200`, stripped `/health` -> `200`, `/api/agents/semantic-match` -> `401`), `src/utils/authHelpers.test.ts`, and `tests/e2e.test.ts` (`E2E 1–3`).
