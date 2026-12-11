# Testing & Quality Assurance Strategy

**Application:** The Lost & Found Detective (`https://github.com/dheeraj276-K/promptwar-3`)

---

## 1. Automated Verification Matrix

| Suite                        | Command                        | Tooling                                                                     | Scope & Verified Result                                     |
| :--------------------------- | :----------------------------- | :-------------------------------------------------------------------------- | :---------------------------------------------------------- |
| **Typecheck & Lint**         | `npm run lint`                 | `tsc --noEmit` + ESLint 9 (`typescript-eslint`, `react-hooks`, `jsx-a11y`)  | **0 errors, 0 warnings**                                    |
| **Rules Audit**              | `npm run lint:rules`           | ESLint `@firebase/eslint-plugin-security-rules`                             | **0 errors, 0 warnings**                                    |
| **Formatting**               | `npm run format:check`         | Prettier 3.10.2                                                             | **100% formatted**                                          |
| **Dependency Audit**         | `npm audit --audit-level=high` | npm lockfile audit                                                          | **0 vulnerabilities**                                       |
| **Unit & API Coverage**      | `npm run test:coverage`        | Node 22 `node:test` + V8 coverage (`tsx`)                                   | **44 / 44 passed** (`94.58%` lines, `91.45%` funcs)         |
| **Firestore Emulator**       | `npm run test:rules`           | `firebase emulators:exec --only firestore` + `@firebase/rules-unit-testing` | **9 / 9 passed** against live Emulator                      |
| **WCAG 2.2 AA & Responsive** | `npm run test:a11y`            | Playwright headless Chromium + `axe-core`                                   | **4 / 4 passed** (all 9 pages + both modals + 3 viewports)  |
| **End-to-End Journeys**      | `npm run test:e2e`             | Playwright headless Chromium + production Express server                    | **3 / 3 passed** (Validation, 7-step lifecycle, My Reports) |
| **Production Build**         | `npm run build`                | Vite 8 (`vite build`)                                                       | **Built in 484ms** (entry JS `184.63 kB`)                   |

---

## 2. Suite Details

### Unit, Domain Engines & API Security (`npm run test:coverage`)

- `src/utils/agents.test.ts` — Deterministic multi-agent matching weights, time windows, ownership verification questions/redaction, Haversine spatial grid quantization, validation & prompt-injection guards, duplicate report detection, deduplicated notifications, dual-party recovery state transitions, safe image URL checks, and analytics separation.
- `src/utils/authHelpers.test.ts` — Firebase Auth error mapping, popup/redirect/iframe flows, and `resolveAuthorizedUserRole` custom-claim + `/admins/{uid}` authorization checks.
- `server/api.test.ts` — Direct Express HTTP integration + compiled `api/index.ts` Vercel ESM entry handler verification: Helmet headers, strict CORS allowlist + same-origin `Host` checks, global & Upstash Redis rate limiting with failover, RS256 JWT verification (`email_verified`, expiry, audience, issuer, tampered signatures), binary magic-byte inspection, SHA-256 caching, prototype pollution blocking, schema limits, and Gemini error redaction.

### Live Firestore Security Rules (`npm run test:rules`)

- Runs real reads/writes via `firebase.json` (`port: 8180`, `singleProjectMode: true`) against `firestore.rules` with `initializeTestEnvironment` across unauthenticated contexts, unverified-email contexts, multiple distinct student UIDs, custom-claim admins, and `/admins/{uid}` admins.

### Accessibility & Responsive Design (`npm run test:a11y`)

- **A. Keyboard Navigation:** Skip-to-content (`#top`) focus transfer, Enter activation, and Workspace sidebar keyboard navigation.
- **B. WCAG 2.2 AA (`axe-core`):** Zero critical/serious violations across Landing (`/`), Dashboard (`dashboard`), Report Lost (`report-lost`), Report Found (`report-found`), Smart Matching (`matches`), Campus Map (`map`), Notifications (`notifications`), My Reports (`my-reports`), Admin & Analytics (`admin`), `VerificationModal`, and `ReportDetailModal`, plus alt-text and accessible-button-name invariants.
- **C. Visual Focus & Accessible Alternative:** List/Table alternative rendering alongside Maps and visible focus outlines.
- **D. Responsive Layouts:** Zero horizontal overflow across Mobile (`375×667`), Tablet (`768×1024`), and Desktop (`1280×800`) on all 8 audited routes, plus `>= 28px` mobile touch target verification.

### End-to-End Journeys (`npm run test:e2e`)

- **E2E 1:** Report validation errors, invalid `.svg` image rejection alert, and live browser `POST /api/agents/semantic-match` `401` guard.
- **E2E 2:** Complete Lost -> Report Found -> Run Smart Match Scan -> Verification Answer Submission -> Admin & Analytics Sandbox Review -> Approval & `RCV-*` Handover Code Issuance -> Dual Owner + Finder Handover Completion.
- **E2E 3:** My Reports inline editing modal workflow & Notifications unread filtering (`Mark All Read` -> `Unread (0)`).

---

## 3. Continuous Integration (`.github/workflows/ci.yml`)

Every push and pull request runs the complete pipeline on Ubuntu with Node.js 22 (`npm ci` cache) and Temurin Java 21 (`actions/setup-java@v4`):

1. `npm audit --audit-level=high`
2. `npm run lint` & `npm run lint:rules`
3. `npm run format:check`
4. `npm run test:coverage`
5. `npm install -g firebase-tools@15` -> `npm run test:rules` (live Firestore Emulator)
6. `npm run build`
7. `npx playwright install --with-deps chromium` -> `npm run test:a11y` & `npm run test:e2e`
