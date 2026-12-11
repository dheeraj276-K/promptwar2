# The Lost & Found Detective

**Tagline:** _Find What Matters. Recover What Belongs._

- **Repository:** [`https://github.com/dheeraj276-K/promptwar-3`](https://github.com/dheeraj276-K/promptwar-3)
- **Live Deployment:** [`https://promptwar-3.vercel.app/`](https://promptwar-3.vercel.app/)

An intelligent, security-hardened AI-powered Campus Lost & Found platform built with React 19, TypeScript, Tailwind CSS v4, Express / Vercel Node ESM Serverless APIs, Google Gemini multimodal models (`gemini-2.5-flash`), Google Maps Platform, and Firebase Authentication, Cloud Firestore & Firebase Storage.

---

## 1. Problem Statement & Evaluation Alignment

### Original Project Mission

> **Project: The Lost & Found Detective — AI-Powered Intelligent Campus Lost & Found Platform**
>
> Design, develop, test, and deliver a production-quality, responsive AI-powered Lost & Found web application (**The Lost & Found Detective**, _"Find What Matters. Recover What Belongs."_) that solves the complete campus recovery problem rather than demonstrating a static UI, maximizing performance across six evaluation dimensions:
>
> 1. **Problem Statement Alignment** — Complete Lost/Found reporting, multimodal image analysis, spatial mapping, intelligent multi-agent matching, isolated ownership verification, notifications, and dual-party recovery coordination.
> 2. **Code Quality** — Modular TypeScript architecture, custom React hooks (`useToast`, `useWorkspaceAuth`), strict type safety, zero lint errors, and clean separation of pure domain engines from UI/server boundaries.
> 3. **Security** — Firebase RS256 ID-token verification, Helmet headers, strict CORS (allowlist + strict same-origin `Host` validation), auth-before-throttle per-UID & global rate limiting (Upstash Redis REST + sliding-window fallback), magic-byte & prototype-pollution validation, custom-claim + directory admin RBAC, and live-emulator-tested `firestore.rules`.
> 4. **Efficiency** — Lazy-loaded routes/modals (`React.lazy`), vendor chunk splitting (`484ms` build, `184.63 kB` entry JS), memoized scoring/lookup maps, client pagination (`MATCHES_PAGE_SIZE = 8`, `ADMIN_PAGE_SIZE = 10`), SHA-256 image deduplication, and in-flight AI request coalescing.
> 5. **Testing** — Comprehensive automated testing across Node V8 unit/API coverage (`44/44`), live Firebase Firestore Emulator security rules (`9/9`), headless Chromium WCAG 2.2 AA `axe-core` + responsive tests (`4/4`), and end-to-end user journeys (`3/3`), automated in GitHub Actions CI.
> 6. **Accessibility** — WCAG 2.2 AA compliance verified via `eslint-plugin-jsx-a11y` and live headless Chromium `axe-core` audits across the Landing Page, all 8 workspace views, and both modals.

### Campus Challenges Solved

University campuses handle hundreds of lost and found belongings each semester across libraries, engineering buildings, dining commons, lecture halls, and recreation centers. Traditional bulletin boards and spreadsheets break down because:

1. **Low Match Discovery:** Item descriptions written by losers and finders use inconsistent phrasing, hiding genuine matches.
2. **Fraudulent Claims & Privacy Exposure:** Posting serial numbers, locker locations, or private contents publicly invites false claims and exposes student contact details.

**The Lost & Found Detective** solves both issues through a **Six-Agent Investigation Pipeline**, **Isolated Private-Intake Subcollections**, and **Human-in-the-Loop Governance**:

- Private verification marks, contact preferences, and storage locker details remain isolated in Firestore `/private/details` subcollections readable only by the creator and verified Campus Safety admins (`isAdmin()`).
- AI analyzes images, computes semantic alignment, and assists claim evaluation, while **human Campus Safety admins** retain exclusive authority to approve claims and issue single-use `RCV-*` handover codes.

---

## 2. Requirement-to-Feature Mapping

| Problem / Evaluation Requirement      | Implemented Feature & Module                                                                                                                                                                                                                                                                                                                       |
| ------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Multimodal Image Understanding**    | `server/agents/imageDetective.ts` + `src/components/ReportForm.tsx` — Client-side JPEG compression & SHA-256 hashing, server-side magic-byte verification, and structured Gemini schema extraction (`category`, `primaryColor`, `brandOrModel`, `distinguishingMarks`, `privacyRedactionWarning`).                                                 |
| **Lost & Found Intake Workflows**     | `src/components/ReportForm.tsx` + `src/utils/validation.ts` — Full Lost and Found workflows with inline ARIA validation, duplicate-submission guard, unique report codes (`LST-*` / `FND-*`), and campus zone coordinate quantization.                                                                                                             |
| **Intelligent Multi-Agent Matching**  | `src/utils/matchingEngine.ts` + `server/agents/semanticMatcher.ts` + `src/components/SmartMatchingView.tsx` — Tunable 6-factor deterministic weighting (visual, description, category, traits, Haversine distance, timeline) blended (`70% / 30%`) with cached Gemini semantic comparison, Category & Timeframe filters, and client pagination.    |
| **Campus Geolocation & Mapping**      | `src/components/MapExplorer.tsx` + `src/components/LocationPicker.tsx` + `src/utils/locationIntelligence.ts` — Lazy-loaded `@vis.gl/react-google-maps` `AdvancedMarker` pins (Lost=Orange, Found=Green, Match=Blue, Recovered=Grey), Haversine proximity strip, browser geolocation with fallback, and paginated WCAG Directory List view.         |
| **Ownership Verification & Handover** | `src/components/VerificationModal.tsx` + `src/utils/verificationEngine.ts` + `server/agents/ownershipVerifier.ts` + `src/utils/recoveryCoordinator.ts` — Item-specific challenge questions, sealed claimant intake when private details are isolated, admin private-intake alignment check, handover code generation, and dual-party confirmation. |
| **Notifications & My Reports**        | `src/components/NotificationsView.tsx` + `src/components/MyReportsView.tsx` + `src/utils/notificationEngine.ts` — Deduplicated alert inbox with pagination, read-state tracking, report editing, and accessible archive confirmation dialogs.                                                                                                      |
| **Admin Console & Analytics**         | `src/components/AdminDashboardView.tsx` + `src/utils/analyticsEngine.ts` — Role-gated moderation queue (paginated), verification approval queue, immutable audit trail (paginated), and real vs. demo metrics separated cleanly.                                                                                                                   |
| **API & Infrastructure Security**     | `server/security.ts`, `server/app.ts`, `api/index.ts`, `firestore.rules`, `storage.rules` — Helmet headers, strict CORS allowlist + Host verification, per-UID/global rate limiting (Upstash Redis REST + memory fallback), Firebase RS256 auth before AI throttling, prototype pollution guards, and claim/directory admin RBAC.                  |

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
│ Express API (server.ts & api/index.ts)    │   │ Firebase Cloud Backend    │
│  ├─ Helmet + Strict CORS (Allowlist+Host) │   │  ├─ firestore.rules       │
│  ├─ Upstash Redis / Sliding-Window Limits │   │  ├─ storage.rules         │
│  ├─ Firebase RS256 Auth (Pre-Quota)       │   │  ├─ Custom Claims +       │
│  ├─ Prototype Pollution + Body Size Caps  │   │  │   /admins/{uid} RBAC   │
│  └─ /api/agents/* & /api/geocode          │   │  └─ /private/details      │
└───────────────┬───────────────────────────┘   └───────────────────────────┘
                ▼
┌───────────────────────────────────────────────────────────────────────────┐
│ Google Gemini Server SDK (@google/genai · gemini-2.5-flash)               │
│  ├─ Agent 1: Image Detective (SHA-256 24h Cache + In-Flight Dedup)        │
│  ├─ Agent 2: Semantic Matcher (Score >= 25 Gate + 6h Cache + Dedup)       │
│  └─ Agent 4: Ownership Verifier (Prompt-Delimited Secret Evaluation)      │
└───────────────────────────────────────────────────────────────────────────┘
```

### Technology Stack

- **Frontend:** React 19, TypeScript, Vite 8, Tailwind CSS v4, Lucide Icons, `@vis.gl/react-google-maps`
- **Backend / Serverless:** Express 4, Helmet 9, CORS, custom sliding-window & Upstash Redis REST rate limiter (`server/security.ts`), Vercel Node ESM Serverless (`api/index.ts` with explicit `.js` ESM imports)
- **AI Engine:** `@google/genai` SDK using `gemini-2.5-flash` (supporting `gemini-2.5-pro` & `gemini-2.5-flash-lite`)
- **Database, Auth & Storage:** Firebase Authentication (Google Sign-In), Cloud Firestore, Firebase Storage
- **Quality & Testing:** ESLint 9 (`typescript-eslint`, `eslint-plugin-react-hooks`, `eslint-plugin-jsx-a11y`, `@firebase/eslint-plugin-security-rules`), Prettier, Node `node:test` + V8 coverage, `@firebase/rules-unit-testing` + Firestore Emulator, Playwright + `axe-core` WCAG 2.2 AA, GitHub Actions CI (`npm ci`)

### Multi-Agent Responsibilities

| Agent                               | Module                                                                  | Role                                                                                                                                                            |
| ----------------------------------- | ----------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **1. Image Detective Agent**        | `server/agents/imageDetective.ts`                                       | Validates image magic bytes, deduplicates by SHA-256 hash (`Map` 24h cache + in-flight coalescing), extracts structured visual attributes, and flags IDs/cards. |
| **2. Semantic Matching Agent**      | `src/utils/matchingEngine.ts`, `server/agents/semanticMatcher.ts`       | Combines 6 weighted deterministic criteria (`70%`) with Gemini semantic reasoning (`30%`), skipping Gemini calls when deterministic compatibility `< 25%`.      |
| **3. Location Intelligence Agent**  | `src/utils/locationIntelligence.ts`                                     | Calculates Haversine great-circle campus distances and snaps public map coordinates to a ~35m campus grid (`0.0003` degrees).                                   |
| **4. Ownership Verification Agent** | `src/utils/verificationEngine.ts`, `server/agents/ownershipVerifier.ts` | Generates category-aware challenge questions and routes borderline/suspicious or sealed-intake responses to human Campus Safety administrators.                 |
| **5. Notification Agent**           | `src/utils/notificationEngine.ts`                                       | Creates structured alerts keyed by `dedupeKey` to prevent duplicate notifications.                                                                              |
| **6. Recovery Coordinator Agent**   | `src/utils/recoveryCoordinator.ts`                                      | Issues `RCV-*` handover codes upon admin approval and requires dual-party or admin confirmation to mark reports `recovered`.                                    |

---

## 4. API Endpoints

All protected endpoints require `Authorization: Bearer <Firebase ID Token>` with a verified email (`email_verified: true`) and enforce per-UID throttling (`25 req/min`) plus global IP throttling (`120 req/min`).

| Method & Path                       | Auth Required | Payload Limit | Purpose                                                                             |
| ----------------------------------- | ------------- | ------------- | ----------------------------------------------------------------------------------- |
| `GET /api/health`                   | Public        | —             | Returns service health, storage backend (`firebase-storage`), and key availability  |
| `POST /api/agents/image-detective`  | Yes (RS256)   | `6mb`         | Magic-byte validated Gemini visual extraction with SHA-256 24h deduplication cache  |
| `POST /api/agents/semantic-match`   | Yes (RS256)   | `100kb`       | Deterministic + Gemini semantic compatibility scoring (`< 25` deterministic gate)   |
| `POST /api/agents/verify-ownership` | Yes (RS256)   | `100kb`       | Evaluates claimant proof against isolated hidden characteristics                    |
| `GET /api/geocode?address=...`      | Yes (RS256)   | Query string  | Server-side Google Maps Geocoding proxy keeping `GOOGLE_MAPS_SERVER_API_KEY` secret |

---

## 5. Application Screenshots

Live verification renders of the application are stored under `docs/screenshots/` and verified across desktop (`1440×900`) and mobile (`375×667`) viewports in headless Chromium (`playwright-cli`) with zero console errors and zero horizontal overflow.

---

## 6. Security Hardening

- **HTTP Security Headers (`helmet`):** Sets `X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`, and `Cross-Origin-Opener-Policy: same-origin-allow-popups` while preserving iframe preview compatibility.
- **Strict CORS Policy (`cors` + Host matching):** Validates incoming `Origin` headers against configured origins (`APP_URL`, `VERCEL_URL`, `VERCEL_PROJECT_PRODUCTION_URL`, `ALLOWED_ORIGINS`, `localhost:3000`) plus strict HTTP/HTTPS `Host` same-origin matching; untrusted cross-origin requests receive HTTP `403`.
- **Rate Limiting (`server/security.ts`):** Applies `120 req/min` globally across `/api/*` and `25 req/min` per authenticated UID on `/api/agents/*` and `/api/geocode`, returning `X-RateLimit-*` and `Retry-After` headers. Supports Upstash Redis REST distributed counting with sliding-window memory fallback.
- **Firebase RS256 ID Token Verification:** All `/api/agents/*` and `/api/geocode` endpoints verify RS256 signatures against Google's x509 public keys **before** consuming user AI rate quotas, enforcing issuer, audience, expiration, and `email_verified === true`.
- **Privilege Escalation & Hardcoded Allowlist Removal (`firestore.rules`, `src/utils/authHelpers.ts`):** Eliminated hardcoded admin emails across rules, client services, demo seeds, and scripts. Admin authorization (`isAdmin()`) enforces verified email plus either `request.auth.token.admin == true` custom claims or an explicit `admins/{uid}` document.
- **Relational Integrity & Payload Guards:** Strict per-route JSON body caps (`6mb` for `image-detective`, `100kb` for `semantic-match` and `verify-ownership`), prototype pollution blocking (`400`), sealed claimant verification when private intake details are hidden, and Firestore `get()` relational ownership checks.

---

## 7. Setup, Environment & Deployment

### Prerequisites

- Node.js 22+ and npm (`package-lock.json` is the single authoritative lockfile)
- Java 21+ (for local Firebase Firestore Emulator testing via `npm run test:rules`)
- Gemini API key (`GEMINI_API_KEY`)
- Google Maps Platform API key (`VITE_GOOGLE_MAPS_API_KEY`, referrer-restricted; optional `GOOGLE_MAPS_SERVER_API_KEY` for `/api/geocode`)
- Firebase project (`firebase-applet-config.json`) with Authentication (Google provider), Cloud Firestore, and Firebase Storage enabled

### Local Development

```bash
npm ci
cp .env.example .env
# Populate GEMINI_API_KEY, VITE_GOOGLE_MAPS_API_KEY, and GOOGLE_MAPS_SERVER_API_KEY in .env
npm run dev
```

The Express + Vite dev server runs at `http://localhost:3000`.

### Environment Variables (`.env.example`)

| Variable                                              | Purpose                                                                            |
| ----------------------------------------------------- | ---------------------------------------------------------------------------------- |
| `GEMINI_API_KEY`                                      | Server-side Gemini API key (never bundled to browser)                              |
| `GEMINI_MODEL`                                        | Active supported model ID (`gemini-2.5-flash` default)                             |
| `APP_URL`                                             | Primary application origin for CORS & redirects                                    |
| `ALLOWED_ORIGINS`                                     | Comma-separated extra allowed CORS origins (e.g. `https://promptwar-3.vercel.app`) |
| `FIREBASE_PROJECT_ID`                                 | Firebase project ID override for serverless token verification                     |
| `VITE_GOOGLE_MAPS_API_KEY`                            | Browser Google Maps JS API key (HTTP-referrer restricted)                          |
| `GOOGLE_MAPS_SERVER_API_KEY`                          | Server-side key for `/api/geocode` REST proxy                                      |
| `UPSTASH_REDIS_REST_URL` / `UPSTASH_REDIS_REST_TOKEN` | Optional distributed rate-limiter backend for multi-instance deployments           |

### Vercel Deployment & Manual Remote Steps (`promptwar-3`)

`vercel.json` configures `"rewrites": [{ "source": "/api/(.*)", "destination": "/api" }, { "source": "/((?!api(?:/|$)).*)", "destination": "/index.html" }]` and bundles `firebase-applet-config.json` into `api/**/*.ts`. All relative imports reachable from `api/index.ts` use explicit `.js` ESM specifiers so Vercel Node 22 ESM executes `/api/*` cleanly.

Before serving production traffic at `https://promptwar-3.vercel.app/`, confirm these remote dashboard settings:

1. **Vercel Environment Variables (`dheeraj276-K/promptwar-3`):**
   - Set `GEMINI_API_KEY`, `VITE_GOOGLE_MAPS_API_KEY`, `GOOGLE_MAPS_SERVER_API_KEY`, `FIREBASE_PROJECT_ID`, and `ALLOWED_ORIGINS` (`https://promptwar-3.vercel.app`) in Vercel Project Settings -> Environment Variables.
   - Restrict `VITE_GOOGLE_MAPS_API_KEY` in Google Cloud Console by HTTP referrer (`https://promptwar-3.vercel.app/*`, `http://localhost:3000/*`) and Maps JavaScript / Places APIs; keep `GEMINI_API_KEY` and `GOOGLE_MAPS_SERVER_API_KEY` server-only.
2. **Firebase Rules, Claims & Auth Domains:**
   - Deploy `firestore.rules` and `storage.rules` (`firebase deploy --only firestore:rules,storage`).
   - Grant admin access explicitly using Firebase Admin SDK (`scripts/setAdminClaim.ts` against a real service account) and/or an `admins/{uid}` document.
   - Ensure `promptwar-3.vercel.app` is added under **Firebase Authentication -> Settings -> Authorized domains**.

---

## 8. Verification, Testing & Accessibility

GitHub Actions (`.github/workflows/ci.yml`) runs Java 21 setup, `npm ci`, `npm audit --audit-level=high`, `npm run lint`, `npm run lint:rules`, `npm run format:check`, `npm run test:coverage`, `npm run test:rules`, `npm run build`, Playwright Chromium setup, `npm run test:a11y`, and `npm run test:e2e`.

### Verification Commands

```bash
npm run lint           # TypeScript typecheck (tsc --noEmit) + ESLint (TypeScript, React Hooks, jsx-a11y)
npm run lint:rules     # ESLint audit on firestore.rules (@firebase/eslint-plugin-security-rules)
npm run format:check   # Prettier formatting verification
npm run test:coverage  # 44 unit + API tests with Node V8 coverage
npm run test:rules     # 9 real Firebase Firestore Emulator integration tests (@firebase/rules-unit-testing)
npm run test:a11y      # 4 Playwright + axe-core WCAG 2.2 AA & 3-viewport responsiveness suites
npm run test:e2e       # 3 full-stack headless Chromium user journey tests
npm run build          # Production Vite client bundle with code-split lazy chunks
```

For full details, see [`SECURITY.md`](SECURITY.md), [`TESTING.md`](TESTING.md), [`QUALITY_REPORT.md`](QUALITY_REPORT.md), and [`EVALUATION_REPORT.md`](EVALUATION_REPORT.md).
