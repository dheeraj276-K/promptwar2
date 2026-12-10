# The Lost & Found Detective

**Tagline:** _Find What Matters. Recover What Belongs._

**Live Deployment:** [`https://promptwar10.vercel.app`](https://promptwar10.vercel.app)

An intelligent, security-hardened AI-powered Campus Lost & Found platform built with React 19, TypeScript, Tailwind CSS v4, Express / Vercel Serverless APIs, Google Gemini multimodal models (`gemini-2.5-flash`), Google Maps Platform, and Firebase Authentication, Cloud Firestore & Firebase Storage.

---

## 1. Problem Statement & Evaluation Alignment

### Original Project Mission

> **Project: The Lost & Found Detective — AI-Powered Intelligent Campus Lost & Found Platform**
>
> Design, develop, test, and deliver a production-quality, responsive AI-powered Lost & Found web application (**The Lost & Found Detective**, _"Find What Matters. Recover What Belongs."_) that solves the complete campus recovery problem rather than demonstrating a static UI, maximizing performance across six evaluation dimensions:
>
> 1. **Problem Statement Alignment** — Complete Lost/Found reporting, multimodal image analysis, spatial mapping, intelligent multi-agent matching, ownership verification, notifications, and recovery coordination.
> 2. **Code Quality** — Modular TypeScript architecture, custom hooks, strict type safety, zero lint errors, and clean separation of pure domain logic from UI/server boundaries.
> 3. **Security** — Firebase RS256 ID-token verification, Helmet headers, strict CORS, `express-rate-limit` throttling, input/magic-byte validation, prototype-pollution protection, and Firestore/Storage rules.
> 4. **Efficiency** — Lazy-loaded routes/maps (`React.lazy`), vendor chunk splitting, SHA-256 image deduplication, in-flight AI request coalescing, and client-side image compression.
> 5. **Testing** — Unit, integration, API security, edge-case, and security-rules tests with V8 coverage reporting and GitHub Actions CI.
> 6. **Accessibility** — WCAG 2.2 AA compliance (keyboard navigation, skip links, focus management, ARIA live regions, labels, alt text, and accessible map table fallback).

### Campus Challenges Solved

University campuses handle hundreds of lost and found belongings each semester across libraries, engineering buildings, dining commons, lecture halls, and recreation centers. Traditional bulletin boards and spreadsheets break down because:

1. **Low Match Discovery:** Item descriptions written by losers and finders use inconsistent phrasing, hiding genuine matches.
2. **Fraudulent Claims & Privacy Exposure:** Posting serial numbers, locker locations, or private contents publicly invites false claims and exposes student contact details.

**The Lost & Found Detective** solves both issues through a **Six-Agent Investigation Pipeline**, **Isolated Private-Intake Subcollections**, and **Human-in-the-Loop Governance**:

- Private verification marks, contact preferences, and storage locker details remain isolated in Firestore `/private/details` subcollections readable only by the creator and verified Campus Safety admins.
- AI analyzes images, computes semantic alignment, and evaluates claim plausibility, while **human Campus Safety admins** retain exclusive authority to approve claims and issue single-use `RCV-*` handover codes.

---

## 2. Requirement-to-Feature Mapping

| Problem / Evaluation Requirement      | Implemented Feature & Module                                                                                                                                                                                                                                                                                                                                    |
| ------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Multimodal Image Understanding**    | `server/agents/imageDetective.ts` + `src/components/ReportForm.tsx` — Client-side JPEG compression & SHA-256 hashing, server-side magic-byte check, and structured Gemini schema extraction (`category`, `primaryColor`, `brandOrModel`, `distinguishingMarks`, `privacyRedactionWarning`).                                                                     |
| **Lost & Found Intake Workflows**     | `src/components/ReportForm.tsx` + `src/utils/validation.ts` — Full Lost and Found workflows with inline validation, duplicate-submission prevention, unique report codes (`LST-*` / `FND-*`), and campus zone coordinate quantization.                                                                                                                          |
| **Intelligent Multi-Agent Matching**  | `src/utils/matchingEngine.ts` + `server/agents/semanticMatcher.ts` — Tunable 6-factor deterministic weighting (visual, description, category, traits, Haversine distance, timeline) blended (`70% / 30%`) with cached Gemini semantic comparison, plus Category & Timeframe filtering.                                                                         |
| **Campus Geolocation & Mapping**      | `src/components/MapExplorer.tsx` + `src/components/LocationPicker.tsx` + `src/utils/locationIntelligence.ts` — Lazy-loaded `@vis.gl/react-google-maps` `AdvancedMarker` pins (Lost=Orange, Found=Green, Match=Blue, Recovered=Grey), Haversine proximity strip, browser geolocation with fallback, and paginated WCAG Directory List view.                      |
| **Ownership Verification & Handover** | `src/components/VerificationModal.tsx` + `src/utils/verificationEngine.ts` + `server/agents/ownershipVerifier.ts` + `src/utils/recoveryCoordinator.ts` — Item-specific challenge questions without revealing hidden answers, prompt-injection defense, admin private-intake alignment check, handover code generation, and dual-party confirmation.           |
| **Notifications & My Reports**        | `src/components/NotificationsView.tsx` + `src/components/MyReportsView.tsx` + `src/utils/notificationEngine.ts` — Deduplicated alert inbox with pagination, read-state tracking, report editing, and archiving confirmation dialogs.                                                                                                                            |
| **Admin Console & Analytics**         | `src/components/AdminDashboardView.tsx` + `src/utils/analyticsEngine.ts` — Role-gated moderation queue (paginated), verification approval queue, audit trail (paginated), and real vs. demo metrics separated cleanly.                                                                                                                                          |
| **API & Infrastructure Security**     | `server/security.ts`, `server/app.ts`, `firestore.rules`, `storage.rules` — Helmet headers, strict CORS allowlist, `express-rate-limit` (with optional Upstash Redis Store), Firebase RS256 verification before AI throttling, prototype pollution guards, per-route body caps, and verified Firebase Storage uploads.                                         |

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
│  ├─ Helmet + Strict CORS                  │   │  ├─ firestore.rules       │
│  ├─ express-rate-limit (IP + Per-UID)     │   │  ├─ storage.rules         │
│  ├─ Firebase RS256 Token Verification     │   │  └─ /private/details      │
│  ├─ Prototype Pollution + Body Size Caps  │   └───────────────────────────┘
│  └─ /api/agents/* & /api/geocode          │
└───────────────┬───────────────────────────┘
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
- **Backend / Serverless:** Express 4, Helmet 9, CORS, `express-rate-limit` 8 (with optional Upstash Redis REST Store), Vercel Node Serverless (`api/index.ts`)
- **AI Engine:** `@google/genai` SDK using `gemini-2.5-flash` (supporting `gemini-2.5-pro` & `gemini-2.5-flash-lite`)
- **Database, Auth & Storage:** Firebase Authentication (Google Sign-In), Cloud Firestore, Firebase Storage
- **Quality & Testing:** ESLint 9 (`typescript-eslint`, `eslint-plugin-react-hooks`, `eslint-plugin-jsx-a11y`, `@firebase/eslint-plugin-security-rules`), Prettier, Node `node:test` + V8 coverage, GitHub Actions CI (`npm ci`)

### Multi-Agent Responsibilities

| Agent                               | Module                                                                  | Role                                                                                                                                                            |
| ----------------------------------- | ----------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **1. Image Detective Agent**        | `server/agents/imageDetective.ts`                                       | Validates image magic bytes, deduplicates by SHA-256 hash (`Map` 24h cache + in-flight coalescing), extracts structured visual attributes, and flags IDs/cards. |
| **2. Semantic Matching Agent**      | `src/utils/matchingEngine.ts`, `server/agents/semanticMatcher.ts`       | Combines 6 weighted deterministic criteria (`70%`) with Gemini semantic reasoning (`30%`), skipping Gemini calls when deterministic compatibility `< 25%`.      |
| **3. Location Intelligence Agent**  | `src/utils/locationIntelligence.ts`                                     | Calculates Haversine great-circle campus distances and snaps public map coordinates to a ~35m campus grid (`0.0003` degrees).                                   |
| **4. Ownership Verification Agent** | `src/utils/verificationEngine.ts`, `server/agents/ownershipVerifier.ts` | Generates category-aware challenge questions and routes borderline/suspicious responses to human Campus Safety administrators.                                  |
| **5. Notification Agent**           | `src/utils/notificationEngine.ts`                                       | Creates structured alerts keyed by `dedupeKey` to prevent duplicate notifications.                                                                              |
| **6. Recovery Coordinator Agent**   | `src/utils/recoveryCoordinator.ts`                                      | Issues `RCV-*` handover codes upon admin approval and requires dual-party or admin confirmation to mark reports `recovered`.                                    |

---

## 4. API Endpoints

All protected endpoints require `Authorization: Bearer <Firebase ID Token>` with a verified email (`email_verified: true`) and enforce per-UID throttling (`25 req/min`) plus global IP throttling (`120 req/min`).

| Method & Path                  | Auth Required | Payload Limit | Purpose                                                                            |
| ------------------------------ | ------------- | ------------- | ---------------------------------------------------------------------------------- |
| `GET /api/health`              | Public        | —             | Returns service health, storage backend (`firebase-storage`), and key availability |
| `POST /api/agents/image-detective` | Yes (RS256) | `6mb`       | Magic-byte validated Gemini visual extraction with SHA-256 24h deduplication cache |
| `POST /api/agents/semantic-match`  | Yes (RS256) | `100kb`     | Deterministic + Gemini semantic compatibility scoring (`< 25` deterministic gate)  |
| `POST /api/agents/verify-ownership`| Yes (RS256) | `100kb`     | Evaluates claimant proof against isolated hidden characteristics                   |
| `GET /api/geocode?address=...` | Yes (RS256)   | Query string  | Server-side Google Maps Geocoding proxy keeping `GOOGLE_MAPS_SERVER_API_KEY` secret |

---

## 5. Application Screenshots

Captured from the live running application via headless Chromium (`playwright-cli`) at `1440×900`:

| Landing Page                                  | Workspace Dashboard                                    |
| --------------------------------------------- | ------------------------------------------------------ |
| ![Landing Page](docs/screenshots/landing.png) | ![Workspace Dashboard](docs/screenshots/dashboard.png) |

| Campus Map Explorer                              | Admin Console & Analytics                                |
| ------------------------------------------------ | -------------------------------------------------------- |
| ![Campus Map Explorer](docs/screenshots/map.png) | ![Admin Console & Analytics](docs/screenshots/admin.png) |

---

## 6. Security Hardening

- **HTTP Security Headers (`helmet`):** Sets `X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`, and `Cross-Origin-Opener-Policy: same-origin-allow-popups` while preserving iframe preview compatibility.
- **Strict CORS Policy (`cors`):** Validates incoming `Origin` headers against an explicit allowlist derived from `APP_URL`, `VERCEL_URL`, `VERCEL_PROJECT_PRODUCTION_URL`, `ALLOWED_ORIGINS`, and `localhost:3000`; disallowed cross-origin browser requests receive HTTP `403`.
- **Rate Limiting (`express-rate-limit`):** Applies `120 req/min` globally across `/api/*` and `25 req/min` per authenticated UID on `/api/agents/*` and `/api/geocode`, returning `X-RateLimit-*`, `RateLimit`, and `Retry-After` headers. Supports Upstash Redis REST distributed counting with `MemoryStore` fallback.
- **Firebase RS256 ID Token Verification:** All `/api/agents/*` and `/api/geocode` endpoints verify RS256 signatures against Google's x509 public keys **before** consuming user AI rate quotas, enforcing issuer, audience, expiration, and `email_verified === true`.
- **Payload & Prototype-Pollution Guards:** Strict per-route JSON body caps (`6mb` for `image-detective`, `100kb` for `semantic-match` and `verify-ownership`), recursive rejection of `__proto__`, `constructor`, and `prototype` keys (`400`), and schema validation.
- **Firebase Storage & Firestore Rules (`storage.rules`, `firestore.rules`):** Verified-email uploads (`<= 5 MB`, JPEG/PNG/WebP, safe filenames), `allow list: if false;` directory protection on Storage, isolated `/private/details` subcollections, and claimant self-approval blocks.

---

## 7. Setup, Environment & Deployment

### Prerequisites

- Node.js 22+ and npm (`package-lock.json` is the single authoritative lockfile)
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

| Variable                                               | Purpose                                                                     |
| ------------------------------------------------------ | --------------------------------------------------------------------------- |
| `GEMINI_API_KEY`                                       | Server-side Gemini API key (never bundled to browser)                       |
| `GEMINI_MODEL`                                         | Active supported model ID (`gemini-2.5-flash` default)                      |
| `APP_URL`                                              | Primary application origin for CORS & redirects                             |
| `ALLOWED_ORIGINS`                                      | Comma-separated extra allowed CORS origins (e.g. `https://promptwar10.vercel.app`) |
| `FIREBASE_PROJECT_ID`                                  | Firebase project ID override for serverless RS256 token verification        |
| `VITE_GOOGLE_MAPS_API_KEY`                             | Browser Google Maps JS API key (HTTP-referrer restricted)                   |
| `GOOGLE_MAPS_SERVER_API_KEY`                           | Server-side key for `/api/geocode` REST proxy                               |
| `UPSTASH_REDIS_REST_URL` / `UPSTASH_REDIS_REST_TOKEN`  | Optional distributed rate-limiter backend for multi-instance deployments    |

### Vercel Deployment & Manual Remote Steps

`vercel.json` configures `"rewrites": [{ "source": "/api/(.*)", "destination": "/api" }, { "source": "/((?!api(?:/|$)).*)", "destination": "/index.html" }]` and bundles `firebase-applet-config.json` into `api/**/*.ts`.

Before relying on live production traffic at `https://promptwar10.vercel.app`, complete these external setup steps in your GitHub/Vercel/Firebase dashboards:

1. **Remove untracked cache from Git history (if previously committed):**
   ```bash
   git rm -r --cached .gmp_cache
   git commit -m "chore: stop tracking .gmp_cache and migrate to npm lockfile"
   ```
2. **Vercel Environment Variables & Redeploy:**
   - Set `GEMINI_API_KEY`, `VITE_GOOGLE_MAPS_API_KEY`, `GOOGLE_MAPS_SERVER_API_KEY`, `FIREBASE_PROJECT_ID`, and `ALLOWED_ORIGINS` (`https://promptwar10.vercel.app`) in Vercel Project Settings -> Environment Variables.
   - Trigger a fresh Vercel deployment after pushing these changes so `/api/*` serverless routing and the updated Vite bundle go live (prior build returned `404` on `/api/health` and lacked `VITE_GOOGLE_MAPS_API_KEY`).
   - Restrict `VITE_GOOGLE_MAPS_API_KEY` in Google Cloud Console by HTTP referrer (`https://promptwar10.vercel.app/*`, `http://localhost:3000/*`) and Maps JavaScript / Places APIs; keep `GEMINI_API_KEY` and `GOOGLE_MAPS_SERVER_API_KEY` server-only.
3. **Firebase Rules & Auth Domains:**
   - Deploy `firestore.rules` and `storage.rules` (`firebase deploy --only firestore:rules,storage`).
   - Ensure `promptwar10.vercel.app` is added under **Firebase Authentication -> Settings -> Authorized domains**.

---

## 8. Verification, Testing & Accessibility

GitHub Actions (`.github/workflows/ci.yml`) runs `npm ci`, `npm audit`, `npm run lint`, `npm run lint:rules`, `npm run format:check`, `npm run test:coverage`, and `npm run build`.

### Verification Commands

```bash
npm run lint           # TypeScript typecheck (tsc --noEmit) + ESLint (TypeScript, React Hooks, jsx-a11y)
npm run lint:rules     # ESLint audit on firestore.rules (@firebase/eslint-plugin-security-rules)
npm run format:check   # Prettier formatting verification
npm run test:coverage  # 42 tests with Node V8 coverage across agents, matching, Haversine, API security, and rules
npm run build          # Production Vite client bundle with code-split lazy chunks
```

### Verified Local Results

- **`npm audit`:** `0 vulnerabilities` across `524` checked npm packages.
- **`npm run test:coverage`:** `42 passed, 0 failed` (`src/utils/agents.test.ts`, `server/api.test.ts`, `firestore.rules.test.ts`) covering matching engine, empty/invalid inputs, magic-byte image validation, Haversine distance + zero-distance edge case, RS256 Firebase auth, per-UID throttling, prototype pollution, ownership verification, and Firestore/Storage rules (`96.31%` overall tested line coverage).
- **`npm run lint` & `npm run lint:rules`:** Passed with `0 errors, 0 warnings`.
- **Accessibility (WCAG 2.2 AA):** Enforced via `eslint-plugin-jsx-a11y` and verified in headless Chromium (`playwright-cli`) across desktop (`1440×900`) and mobile (`390×844`): skip-to-content navigation, modal/drawer focus management and `Escape` focus restoration, `aria-live` status/error announcements, explicit labels/alt text, `focus-within` upload dropzone ring, and an accessible paginated Directory Table alongside Google Maps.
