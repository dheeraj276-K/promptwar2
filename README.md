# The Lost & Found Detective

**Tagline:** _Find What Matters. Recover What Belongs._

An intelligent, security-hardened AI-powered campus Lost & Found recovery platform built with React, TypeScript, Tailwind CSS, Express / Vercel Serverless APIs, Google Gemini multimodal models, Google Maps Platform, and Firebase Authentication, Cloud Firestore & Firebase Storage.

---

## 1. Problem Statement & Solution

University campuses process hundreds of lost and found items every semester across libraries, engineering labs, dining plazas, auditoriums, and recreation centers. Traditional spreadsheets and public bulletin boards fail in two critical ways:

1. **Low Match Discovery:** Item descriptions written by losers and finders rarely share exact keywords, causing valid matches to go unnoticed.
2. **Fraudulent Claims & Privacy Exposure:** Posting serial numbers, locker locations, or private contents publicly invites bad-faith claims and exposes student contact information.

**The Lost & Found Detective** solves both problems by pairing a **Six-Agent Investigation Pipeline** with **Privacy-First Data Isolation** and **Human-in-the-Loop Governance**:

- AI assists visual analysis, semantic matching, and answer evaluation, while private verification clues, contact preferences, and storage locations remain locked inside isolated Firestore `/private/details` subcollections.
- Only verified Campus Safety administrators can approve claims, issue single-use handover codes, and authorize item release alongside dual-party confirmation.

---

## 2. Requirement-to-Feature Mapping

| Problem / Evaluation Requirement      | Implemented Feature & Module                                                                                                                                                                                                                                                                                                                                    |
| ------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Multimodal Image Understanding**    | `server/agents/imageDetective.ts` + `src/components/ReportForm.tsx` — Client-side JPEG compression & SHA-256 hashing, server-side magic-byte check, and structured Gemini schema extraction (`category`, `primaryColor`, `brandOrModel`, `distinguishingMarks`, `privacyRedactionWarning`).                                                                     |
| **Lost & Found Intake Workflows**     | `src/components/ReportForm.tsx` + `src/utils/validation.ts` — Full Lost and Found workflows with inline validation, duplicate-submission prevention, unique report codes (`LST-*` / `FND-*`), and campus zone coordinate quantization.                                                                                                                          |
| **Intelligent Multi-Agent Matching**  | `src/utils/matchingEngine.ts` + `server/agents/semanticMatcher.ts` — Tunable 6-factor deterministic weighting (visual, description, category, traits, Haversine distance, timeline) blended with cached Gemini semantic analysis.                                                                                                                               |
| **Campus Geolocation & Mapping**      | `src/components/MapExplorer.tsx` + `src/components/LocationPicker.tsx` + `src/utils/locationIntelligence.ts` — Lazy-loaded `@vis.gl/react-google-maps` `AdvancedMarker` pins (Lost=Orange, Found=Green, Match=Blue, Recovered=Grey), Haversine proximity strip, browser geolocation with fallback, and paginated WCAG Directory List view.                      |
| **Ownership Verification & Handover** | `src/components/VerificationModal.tsx` + `src/utils/verificationEngine.ts` + `server/agents/ownershipVerifier.ts` + `src/utils/recoveryCoordinator.ts` — Item-specific challenge questions without revealing hidden answers, prompt-injection defense, suspicious answer flagging, admin approval queue, handover code generation, and dual-party confirmation. |
| **Notifications & My Reports**        | `src/components/NotificationsView.tsx` + `src/components/MyReportsView.tsx` + `src/utils/notificationEngine.ts` — Deduplicated alert inbox with pagination, read-state tracking, report editing, and archiving confirmation dialogs.                                                                                                                            |
| **Admin Console & Analytics**         | `src/components/AdminDashboardView.tsx` + `src/utils/analyticsEngine.ts` — Role-gated moderation queue (paginated), verification approval queue, audit trail (paginated), and real vs. demo metrics separated cleanly.                                                                                                                                          |
| **API & Infrastructure Security**     | `server/security.ts`, `server/app.ts`, `firestore.rules`, `storage.rules` — Helmet headers, strict CORS allowlist, sliding-window rate limiting, Firebase JWT verification, prototype pollution rejection, per-route body limits, and Firebase Storage image uploads.                                                                                           |

---

## 3. Architecture & Six-Agent Pipeline

```text
┌───────────────────────────────────────────────────────────────────────────┐
│ React 19 + TypeScript + Tailwind CSS v4 (Vite SPA, Lazy-Loaded Routes)    │
│  ├─ Landing / Workspace / Report Forms / Smart Matching / My Reports      │
│  ├─ Lazy-Loaded Google Maps (@vis.gl/react-google-maps) & Admin Console   │
│  └─ Firebase Auth (Google Sign-In) + Cloud Firestore + Firebase Storage   │
└───────────────┬───────────────────────────────────────────┬───────────────┘
                │ Bearer Firebase ID Token                  │ Security Rules
                ▼                                           ▼
┌───────────────────────────────────────────┐   ┌───────────────────────────┐
│ Express API (server.ts & Vercel /api)     │   │ Firebase Cloud Backend    │
│  ├─ Helmet + Strict CORS + Rate Limiters  │   │  ├─ firestore.rules       │
│  ├─ Firebase RS256 Token Verification     │   │  ├─ storage.rules         │
│  ├─ Prototype Pollution + Body Size Caps  │   │  └─ /private/details      │
│  └─ /api/agents/* & /api/geocode          │   └───────────────────────────┘
└───────────────┬───────────────────────────┘
                ▼
┌───────────────────────────────────────────────────────────────────────────┐
│ Google Gemini Server SDK (@google/genai · gemini-4-hydrogen)              │
│  ├─ Agent 1: Image Detective (SHA-256 24h Cache + In-Flight Dedup)        │
│  ├─ Agent 2: Semantic Matcher (Score >= 25 Gate + 6h Cache + Dedup)       │
│  └─ Agent 4: Ownership Verifier (Prompt-Delimited Secret Evaluation)      │
└───────────────────────────────────────────────────────────────────────────┘
```

| Agent                               | Module                                                                  | Role                                                                                                                                                            |
| ----------------------------------- | ----------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **1. Image Detective Agent**        | `server/agents/imageDetective.ts`                                       | Validates image magic bytes, deduplicates by SHA-256 hash (`Map` 24h cache + in-flight coalescing), extracts structured visual attributes, and flags IDs/cards. |
| **2. Semantic Matching Agent**      | `src/utils/matchingEngine.ts`, `server/agents/semanticMatcher.ts`       | Combines 6 weighted deterministic criteria (`70%`) with Gemini semantic reasoning (`30%`), skipping Gemini calls when deterministic compatibility `< 25%`.      |
| **3. Location Intelligence Agent**  | `src/utils/locationIntelligence.ts`                                     | Calculates Haversine great-circle campus distances and snaps public map coordinates to a ~35m campus grid (`0.0003` degrees).                                   |
| **4. Ownership Verification Agent** | `src/utils/verificationEngine.ts`, `server/agents/ownershipVerifier.ts` | Generates category-aware challenge questions and routes borderline/suspicious responses to human Campus Safety administrators.                                  |
| **5. Notification Agent**           | `src/utils/notificationEngine.ts`                                       | Creates structured alerts keyed by `dedupeKey` to prevent duplicate notifications.                                                                              |
| **6. Recovery Coordinator Agent**   | `src/utils/recoveryCoordinator.ts`                                      | Issues `RCV-*` handover codes upon admin approval and requires dual-party or admin confirmation to mark reports `recovered`.                                    |

---

## 4. Application Screenshots

Captured live from the running local application via headless Chromium (`playwright-cli`) at `1440×900`:

| Landing Page                                  | Workspace Dashboard                                    |
| --------------------------------------------- | ------------------------------------------------------ |
| ![Landing Page](docs/screenshots/landing.png) | ![Workspace Dashboard](docs/screenshots/dashboard.png) |

| Campus Map Explorer                              | Admin Console & Analytics                                |
| ------------------------------------------------ | -------------------------------------------------------- |
| ![Campus Map Explorer](docs/screenshots/map.png) | ![Admin Console & Analytics](docs/screenshots/admin.png) |

---

## 5. Security Hardening Details

- **HTTP Security Headers (`helmet`):** Sets `X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`, and `Cross-Origin-Opener-Policy: same-origin-allow-popups` while preserving iframe compatibility.
- **Strict CORS Policy (`cors`):** Validates incoming `Origin` headers against an explicit allowlist derived from `APP_URL`, `VERCEL_URL`, `VERCEL_PROJECT_PRODUCTION_URL`, `ALLOWED_ORIGINS`, and `localhost:3000`; disallowed cross-origin browser requests receive HTTP `403`.
- **Per-IP Rate Limiting:** Applies a sliding-window limiter (`120 req/min` globally across `/api/*`, `25 req/min` on `/api/agents/*` and `/api/geocode`) with `X-RateLimit-*` and `Retry-After` response headers.
- **Firebase ID Token Verification:** All `/api/agents/*` and `/api/geocode` endpoints verify RS256 signatures against Google's x509 public keys, check issuer/audience/expiration, and require `email_verified === true`.
- **Payload & Prototype-Pollution Guards:** Tight per-route JSON body caps (`6mb` solely on `/api/agents/image-detective`, `100kb` on `/api/agents/semantic-match` and `/api/agents/verify-ownership`), recursive rejection of `__proto__`, `constructor`, and `prototype` keys (`400`), and schema validation.
- **Stateless Cloud Image Uploads:** Local `.uploads/` disk storage is removed. Authenticated users with verified emails upload validated JPEG/PNG/WebP photos (`<= 5 MB`) directly to **Firebase Storage** (`reports/{userId}/{fileName}`) enforced by `storage.rules`.
- **Firestore Security Rules (`firestore.rules`):** Enforces default-deny catch-all, subcollection secret isolation (`/private/details`), verified-email requirements, role checks via `admins` / `users/{uid}`, and prohibition of claimant self-approval.

---

## 6. Setup & Deployment Instructions

### Prerequisites

- Node.js 22+ and Bun (`bun.lock` single lockfile)
- Gemini API key (`GEMINI_API_KEY`)
- Google Maps Platform API key (`VITE_GOOGLE_MAPS_API_KEY`, referrer-restricted)
- Firebase project (`firebase-applet-config.json`) with Authentication (Google provider), Cloud Firestore, and Firebase Storage enabled

### Local Development

```bash
bun install --frozen-lockfile
cp .env.example .env
# Populate GEMINI_API_KEY and VITE_GOOGLE_MAPS_API_KEY in .env
npm run dev
```

The Express + Vite dev server runs at `http://localhost:3000`.

### Environment Variables (`.env.example`)

| Variable                     | Purpose                                                                 |
| ---------------------------- | ----------------------------------------------------------------------- |
| `GEMINI_API_KEY`             | Server-side Gemini API key (never bundled to browser)                   |
| `GEMINI_MODEL`               | Active supported model ID (`gemini-4-hydrogen` default)                 |
| `APP_URL`                    | Primary application origin for CORS & redirects                         |
| `ALLOWED_ORIGINS`            | Comma-separated additional allowed CORS origins                         |
| `FIREBASE_PROJECT_ID`        | Optional Firebase project ID override for serverless token verification |
| `VITE_GOOGLE_MAPS_API_KEY`   | Client Google Maps JS API key (HTTP-referrer restricted)                |
| `GOOGLE_MAPS_SERVER_API_KEY` | Optional dedicated server-side key for `/api/geocode`                   |

### Vercel Serverless Deployment

`vercel.json` routes `/api/(.*)` to the serverless Express entrypoint in `api/index.ts` and serves the built Vite SPA from `dist/` with security headers.

1. Configure `GEMINI_API_KEY`, `VITE_GOOGLE_MAPS_API_KEY`, `FIREBASE_PROJECT_ID`, and optional `ALLOWED_ORIGINS` / `GOOGLE_MAPS_SERVER_API_KEY` in Vercel Project Environment Variables.
2. Deploy `firestore.rules` and `storage.rules` to your Firebase project via Firebase CLI (`firebase deploy --only firestore:rules,storage`).
3. Deploy via Vercel CLI or GitHub integration (`npm run build`).

---

## 7. Verification, Testing & CI/CD

GitHub Actions (`.github/workflows/ci.yml`) automatically validates formatting, linting, security rules, tests, and production builds on every push and pull request.

### Local Verification Commands

```bash
npm run lint           # TypeScript typecheck (tsc --noEmit) + ESLint (TypeScript, React Hooks, jsx-a11y)
npm run lint:rules     # ESLint audit on firestore.rules (@firebase/eslint-plugin-security-rules)
npm run format:check   # Prettier formatting verification
npm run test:coverage  # 34 tests with Node V8 coverage across agents, API security, and Firestore rules
npm run build          # Production Vite client bundle with code-split lazy chunks
```

### Verified Results

- **`npm run test:coverage`:** `34 passed, 0 failed` (`src/utils/agents.test.ts`, `server/api.test.ts`, `firestore.rules.test.ts`) with `96.58%` line coverage (`72.78%` branches, `91.91%` functions) across tested modules.
- **`npm run lint` & `npm run lint:rules`:** Passed with `0 errors, 0 warnings`.
- **`npm run format:check`:** All matched files conform to Prettier style.
- **`npm run build`:** Succeeded with `MapExplorer`, `AdminDashboardView`, `ReportDetailModal`, and `VerificationModal` emitted as lazy-loaded chunks.
- **Browser Audit (`playwright-cli`):** Verified desktop (`1440×900`) and mobile (`390×844`, `0px` horizontal overflow) views, keyboard skip link, inline form validation, modal focus/Escape restoration, and `0` browser console errors/warnings.

---

## 8. Remaining Setup / Operational Notes

- **Unauthenticated Demo Sandbox:** First-time visitors without Google Sign-In explore interactive sample data (`isDemo: true`); persistent writes, live Gemini image/matching calls, and Firebase Storage uploads require verified Google Sign-In.
- **External Service Deployment:** Deploying `storage.rules` and provisioning production secrets (`GEMINI_API_KEY`, `VITE_GOOGLE_MAPS_API_KEY`) must be performed in the target Firebase and Vercel environments before live production traffic.
