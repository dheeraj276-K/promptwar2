# Security Summary

This audit reviewed authentication boundaries, multi-instance API throttling, cloud storage permissions, client-side image rendering, and ownership verification isolation across **The Lost & Found Detective**. All identified gaps were remediated and covered by automated unit, HTTP integration, and rules tests with zero package vulnerabilities reported across 568 checked dependencies.

## Key Safeguards Applied

1. **Authenticated Quota Isolation & Distributed Rate Limiting (`server/security.ts`, `server/app.ts`)**
   - Protected agent and geocoding routes now execute Firebase ID-token verification **before** applying AI endpoint throttling, keying quota buckets by verified `uid` instead of shared client IP addresses so unauthenticated floods cannot exhaust authenticated users' quotas.
   - `createRateLimiter` supports distributed atomic counting across serverless or multi-instance deployments via Upstash Redis REST (`UPSTASH_REDIS_REST_URL` and `UPSTASH_REDIS_REST_TOKEN`) with a clean fail-open fallback to the sliding-window in-memory limiter when unconfigured or unreachable.
2. **Firebase Storage Access Hardening (`storage.rules`)**
   - Replaced general authenticated read access with explicit `allow get` requiring both authentication and `request.auth.token.email_verified == true`.
   - Explicitly blocked directory listing (`allow list: if false;`) and enforced bounded safe filename characters (`^[a-zA-Z0-9._\-]{1,100}$`), 5 MB size limits, and JPEG/PNG/WebP content types on uploads.
3. **Public Error Hygiene (`server/geminiClient.ts`, `server/app.ts`)**
   - Introduced `sanitizePublicApiError` so upstream network errors, stack fragments, or internal host details are redacted while preserving clear client guidance (`400`, `429`, `502`, `503`).
4. **Client Image Source Sanitization & Isolated Admin Verification (`src/services/apiClient.ts`, `src/components/SmartImage.tsx`, `src/components/VerificationModal.tsx`)**
   - `sanitizeSafeImageSrc` validates rendered `<img src>` values, permitting only `https://`, local bundled `/src/assets/...` images, or strictly matched base64 JPEG/PNG/WebP data URIs while rejecting unsafe protocols and SVG payloads.
   - `VerificationModal` preserves strict Firestore isolation of private intake details from claimants while calculating a live **Isolated Private-Intake Alignment** re-check for authorized administrators and finders against hidden reference details.

---

## PoC Verification

### 1. Per-UID Quota Isolation & Auth-Before-Throttle Ordering

- **Code Trace**: `server/app.ts` orders `requireFirebaseAuth` ahead of `aiRateLimiter` on `/api/agents/image-detective`, `/api/agents/semantic-match`, `/api/agents/verify-ownership`, and `/api/geocode`. `aiRateLimiter` configures `keyExtractor: (req) => req.user?.uid ? \`uid:\${req.user.uid}\` : ...`.
- **Verification**: Verified in `server/api.test.ts` (`AI rate limiter runs after authentication, isolates quota per UID, and Vercel root subpath routing works`): an unauthenticated POST to `/api/agents/verify-ownership` immediately receives `401` without decrementing a signed-in user's quota; User A exhausting `aiMaxRequests: 1` receives `429`, while User B on the same loopback IP still receives `200`.

### 2. Distributed Upstash Redis REST Rate Limiter & Fallback

- **Code Trace**: `server/security.ts` (`createRateLimiter` / `incrementUpstashBucket`) executes a 3-command Redis REST pipeline (`INCR`, `PEXPIRE NX`, `PTTL`) under a `1200ms` abort controller timeout and returns `429` with `Retry-After` when `count > maxRequests`.
- **Verification**: Verified in `server/api.test.ts` (`Distributed Upstash Redis rate limiter tracks across counts, blocks 429, and falls back gracefully on Redis errors`): confirmed `X-RateLimit-Remaining` decrements across requests, `429` + `Retry-After: 45` fires on threshold breach, and simulated `503` Redis outages fail over cleanly to the in-memory limiter (`200`).

### 3. Firebase Storage Rules & Unsafe Image URL Blocking

- **Code Trace**: `storage.rules` enforces `allow get: if request.auth != null && request.auth.token.email_verified == true;`, `allow list: if false;`, and `fileName.matches('^[a-zA-Z0-9._\\-]{1,100}$')`. Client-side `src/services/apiClient.ts` (`sanitizeSafeImageSrc`) guards `SmartImage.tsx` (`<img src={safeSrc}>`).
- **Verification**: Verified in `firestore.rules.test.ts` (`storage.rules enforces default-deny, email_verified get, blocked list, safe filenames, and 5 MB image caps`) and `src/utils/agents.test.ts` (`sanitizeSafeImageSrc allows safe HTTPS, compressed data URIs, and bundled assets while blocking XSS/traversal URIs`).

### 4. Error Trace Redaction & Admin Private-Intake Re-Check

- **Code Trace**: `server/geminiClient.ts` (`sanitizePublicApiError`) maps internal runtime exceptions to safe public messages; `src/components/VerificationModal.tsx` computes `adminPrivateEval` strictly when `isAdmin || foundReport?.reporterId === currentUid` and `effectiveFoundPrivate?.hiddenCharacteristics` is present.
- **Verification**: Unit-tested in `server/api.test.ts` (`sanitizePublicApiError redacts internal error traces while preserving actionable client guidance`) and live-tested in headless Chromium (`ADMIN_PRIVATE_RECHECK_VISIBLE=true` followed by handover issuance `RCV-WDY3DF`).
