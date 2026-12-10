# Security Summary

This audit reviewed authentication boundaries, multi-instance API throttling, cloud storage permissions, client-side image rendering, model configuration, and ownership verification isolation across **The Lost & Found Detective**. All identified gaps were remediated and verified with automated unit, HTTP integration, and rules tests, alongside `npm audit` reporting zero vulnerabilities across 524 checked packages.

## Key Safeguards Applied

1. **Authenticated Quota Isolation, Helmet & `express-rate-limit` (`server/security.ts`, `server/app.ts`)**
   - Protected agent and geocoding routes execute Firebase ID-token verification **before** applying AI endpoint throttling, keying quota buckets by verified `uid` instead of shared IP addresses so unauthenticated traffic cannot exhaust signed-in users' quotas.
   - `createRateLimiter` wraps `express-rate-limit` (`rateLimit`) with `legacyHeaders: true` (`X-RateLimit-*`, `Retry-After`) and `standardHeaders: 'draft-7'`, paired with an optional distributed Upstash Redis REST pipeline backend (`UPSTASH_REDIS_REST_URL` and `UPSTASH_REDIS_REST_TOKEN`) and automatic `MemoryStore` fallback.
   - `createHelmetMiddleware` and `createStrictCorsMiddleware` enforce security headers, strict origin allowlisting, prototype-pollution rejection, and bounded payload size limits (`6mb` for photo uploads, `100kb` for text endpoints).
2. **Firebase Storage & Firestore Access Hardening (`storage.rules`, `firestore.rules`)**
   - Storage rules enforce `allow get: if request.auth != null && request.auth.token.email_verified == true`, block directory listing (`allow list: if false;`), and validate uploaded filenames (`^[a-zA-Z0-9._\-]{1,100}$`), 5 MB size caps, and JPEG/PNG/WebP MIME types.
   - Firestore rules enforce default-deny catch-all, isolated `/private/details` subcollections, verified email on all writes, and role checks prohibiting claimant self-approval.
3. **Supported Gemini Model Configuration & Error Hygiene (`server/geminiClient.ts`, `server/app.ts`)**
   - Standardized the active model ID on `gemini-2.5-flash` (supporting `gemini-2.5-pro` and `gemini-2.5-flash-lite` overrides while rejecting legacy/invalid IDs like `gemini-1.5-*`, `gemini-2.0-*`, and `gemini-4-hydrogen`).
   - `sanitizePublicApiError` strips internal stack traces or upstream host details from HTTP error payloads while preserving clear `400`, `429`, `502`, and `503` guidance.
4. **Client Image Source Sanitization & Isolated Admin Verification (`src/services/apiClient.ts`, `src/components/SmartImage.tsx`, `src/components/VerificationModal.tsx`)**
   - `sanitizeSafeImageSrc` validates rendered `<img src>` values, permitting only `https://`, local bundled `/src/assets/...` images, or strictly matched base64 JPEG/PNG/WebP data URIs while rejecting unsafe schemes and SVG payloads.
   - `VerificationModal` preserves Firestore isolation of private intake details from claimants while calculating a live **Isolated Private-Intake Alignment** re-check for authorized administrators and finders.

---

## PoC Verification

### 1. Per-UID Quota Isolation & Auth-Before-Throttle Ordering

- **Code Trace**: `server/app.ts` orders `requireFirebaseAuth` ahead of `aiRateLimiter` on `/api/agents/image-detective`, `/api/agents/semantic-match`, `/api/agents/verify-ownership`, and `/api/geocode`. `aiRateLimiter` configures `keyExtractor: (req) => req.user?.uid ? \`uid:\${req.user.uid}\` : ...`.
- **Verification**: Verified in `server/api.test.ts` (`AI rate limiter runs after authentication, isolates quota per UID, and Vercel root subpath routing works`): an unauthenticated POST to `/api/agents/verify-ownership` immediately receives `401` without decrementing a signed-in user's quota; User A exhausting `aiMaxRequests: 1` receives `429`, while User B on the same loopback IP still receives `200`.

### 2. `express-rate-limit` + Distributed Upstash Redis REST Store & Fallback

- **Code Trace**: `server/security.ts` (`createRateLimiter` / `incrementUpstashBucket`) wraps `express-rate-limit` around a custom `Store` executing a 3-command Redis REST pipeline (`INCR`, `PEXPIRE NX`, `PTTL`) under a `1200ms` abort controller timeout and returns `429` with `Retry-After` on threshold breach.
- **Verification**: Verified in `server/api.test.ts` (`Distributed Upstash Redis rate limiter tracks across counts, blocks 429, and falls back gracefully on Redis errors`): confirmed `X-RateLimit-Remaining` decrements across requests, `429` + `Retry-After: 45` fires when limit is exceeded, and simulated `503` Redis outages fail over cleanly to `MemoryStore` (`200`).

### 3. Firebase Storage Rules & Unsafe Image URL Blocking

- **Code Trace**: `storage.rules` enforces `allow get: if request.auth != null && request.auth.token.email_verified == true;`, `allow list: if false;`, and `fileName.matches('^[a-zA-Z0-9._\\-]{1,100}$')`. Client-side `src/services/apiClient.ts` (`sanitizeSafeImageSrc`) guards `SmartImage.tsx` (`<img src={safeSrc}>`).
- **Verification**: Verified in `firestore.rules.test.ts` (`storage.rules enforces default-deny, email_verified get, blocked list, safe filenames, and 5 MB image caps`) and `src/utils/agents.test.ts` (`sanitizeSafeImageSrc allows safe HTTPS, compressed data URIs, and bundled assets while blocking XSS/traversal URIs`).

### 4. Supported Gemini Model Validation, Error Redaction & Admin Re-Check

- **Code Trace**: `server/geminiClient.ts` validates `GEMINI_MODEL` against supported `gemini-2.5-*` models and maps errors via `sanitizePublicApiError`; `src/components/VerificationModal.tsx` computes `adminPrivateEval` strictly when `isAdmin || foundReport?.reporterId === currentUid` and `effectiveFoundPrivate?.hiddenCharacteristics` is present.
- **Verification**: Verified in `server/api.test.ts` (`Gemini model configuration uses active supported model and ignores deprecated model IDs` & `sanitizePublicApiError redacts internal error traces while preserving actionable client guidance`) and live-tested in headless Chromium.
