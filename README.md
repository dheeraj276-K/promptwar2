# The Lost & Found Detective

**Tagline:** *Find What Matters. Recover What Belongs.*

An intelligent, security-hardened campus lost-and-found recovery platform powered by Google Gemini multimodal analysis, multi-agent semantic & spatial matching, Google Maps Platform, and Firebase Authentication & Cloud Firestore.

---

## 1. Problem Statement & Solution Overview

Campus communities lose hundreds of personal belongings each semester across libraries, engineering labs, dining halls, and auditoriums. Manual spreadsheets and unverified public message boards cause two core problems:
1. **Low Match Discovery:** Lost and found descriptions rarely use identical phrasing, making simple keyword search ineffective.
2. **Fraudulent Claims & Privacy Exposure:** Publicly posting exact serial numbers, locker locations, or private contents invites bad-faith claims and exposes student data.

**The Lost & Found Detective** solves both challenges through:
- **Six-Agent Collaboration:** Multimodal image understanding, semantic text/attribute matching, Haversine campus proximity intelligence, isolated ownership verification, deduplicated alerts, and recovery handover coordination.
- **Privacy-First Architecture:** Private verification traits, contact channels, and found storage locations are stored in isolated Firestore subcollections readable only by the report creator or verified Campus Safety administrators.
- **Human-in-the-Loop Governance:** AI ranks candidate pairs and evaluates verification answers, but only an authorized Campus Safety administrator can approve a claim and issue a handover code.

---

## 2. Core Features

- **Landing Page & Workspace Navigation:** Clean campus-oriented UX with direct access to the interactive Demo Sandbox or live Google Sign-In workspace.
- **Lost & Found Reporting Workflows:** Client-side image compression, SHA-256 deduplication hash, magic-byte validation, file size/type checks, unique reference IDs (`LST-*` / `FND-*`), duplicate submission prevention, and inline error feedback.
- **Gemini Multimodal Image Intelligence:** Extracts structured JSON attributes (`category`, `objectType`, `primaryColor`, `secondaryColor`, `brandOrModel`, `brandConfidence`, `distinguishingMarks`, `visibleAccessories`, `imageQuality`, `observedSummary`, `uncertainPredictions`, `privacyRedactionWarning`) without inventing unseen details.
- **AI Smart Matching Engine:** Combines configurable deterministic weights (image, description, category, traits, campus proximity, timeline) with server-side Gemini semantic comparison and transparent score breakdowns.
- **Interactive Google Maps Explorer:** Color-coded `AdvancedMarker` pins (Lost = Orange, Found = Green, Potential Match = Blue, Recovered = Grey), category & status filters, campus building quick-jumps, browser Geolocation (with graceful permission denial fallback), and an accessible Directory List toggle.
- **Ownership Verification & Recovery Coordinator:** Dynamic challenge questions derived from isolated intake notes, suspicious/borderline flagging, admin review queue, single-use handover codes, and dual-party confirmation.
- **My Reports, Notifications Center & Admin Analytics:** Full report editing and archiving, deduplicated alert inbox, moderation controls, real database-derived analytics (separating live vs. demo counts), and an audit trail.

---

## 3. Multi-Agent Architecture

| Agent | Module | Responsibility |
| --- | --- | --- |
| **1. Image Detective Agent** | `server/agents/imageDetective.ts` | Validates magic bytes, caches by SHA-256 hash, runs Gemini multimodal structured schema extraction, and flags privacy risks. |
| **2. Semantic Matching Agent** | `src/utils/matchingEngine.ts`, `server/agents/semanticMatcher.ts` | Evaluates 6-factor weighted deterministic compatibility and blends with Gemini semantic reasoning (`70% deterministic / 30% semantic`). |
| **3. Location Intelligence Agent** | `src/utils/locationIntelligence.ts` | Computes Haversine walking distances, assigns campus proximity scores, and snaps public coordinates to a ~11m privacy grid. |
| **4. Ownership Verification Agent** | `src/utils/verificationEngine.ts`, `server/agents/ownershipVerifier.ts` | Builds item-specific questions, evaluates answers deterministically + via Gemini, and routes borderline/suspicious claims to manual review. |
| **5. Notification Agent** | `src/utils/notificationEngine.ts` | Generates structured match/verification/handover alerts protected by `dedupeKey` checks. |
| **6. Recovery Coordinator Agent** | `src/utils/recoveryCoordinator.ts` | Issues single-use handover codes on admin approval and enforces dual-party or admin completion before closing reports as `recovered`. |

---

## 4. Tech Stack

- **Frontend:** React 19, TypeScript, Tailwind CSS v4, Lucide Icons, `@vis.gl/react-google-maps`
- **Backend:** Node.js, Express 4 (`server.ts`, `server/app.ts`)
- **AI SDK:** `@google/genai` (server-side only, `gemini-4-hydrogen`)
- **Auth & Persistence:** Firebase Authentication (Google Sign-In), Cloud Firestore (with strict security rules), Firebase Storage (with authenticated `/api/uploads` fallback)
- **Testing:** Node built-in test runner via `tsx --test`, ESLint Firestore security rules audit (`@firebase/eslint-plugin-security-rules`)

---

## 5. Setup & Installation

### Prerequisites
- Node.js 20+
- A Gemini API key (`GEMINI_API_KEY`)
- A Google Maps Platform API key (`VITE_GOOGLE_MAPS_API_KEY`)
- Firebase project configuration (`firebase-applet-config.json`)

### Local Development
```bash
npm install
cp .env.example .env
# Populate GEMINI_API_KEY and VITE_GOOGLE_MAPS_API_KEY
npm run dev
```
The Express + Vite server listens on **port 3000** (`http://localhost:3000`).

### Environment Variables (`.env.example`)
- `GEMINI_API_KEY` — Server-side Gemini API credential (never exposed to browser bundles)
- `APP_URL` — Public application origin for callbacks and health checks
- `VITE_GOOGLE_MAPS_API_KEY` — Client Google Maps JavaScript API key (HTTP referrer restricted)
- `GOOGLE_MAPS_SERVER_API_KEY` — Optional server-side Geocoding key for `/api/geocode`

---

## 6. Firebase & Security Configuration

- **Blueprint & Rules:** `/firebase-blueprint.json`, `/firestore.rules`, `/storage.rules`
- **PII & Secret Isolation:** Public report listings (`lostReports/{id}`, `foundReports/{id}`) never contain `hiddenCharacteristics`, `storageLocation`, or `contactValue`. Those reside strictly in `/private/details` subcollections restricted to `reporterId == request.auth.uid` or verified administrators.
- **Role-Based Access Control:** Admin actions (`verificationRequests` decisions, `admins` writes, `auditLogs` reads) require verified administrator credentials in Firestore rules.
- **Prompt Injection Defense:** User-supplied text sent to Gemini agents is sanitized and wrapped inside strict XML delimiters with `systemInstruction` enforcement.

---

## 7. API Endpoints (`server/app.ts`)

| Method | Path | Auth Required | Purpose |
| --- | --- | --- | --- |
| `GET` | `/api/health` | No | Service health and integration readiness (`geminiConfigured`, `mapsConfigured`) |
| `POST` | `/api/uploads` | Firebase Bearer | Validates JPEG/PNG/WebP magic bytes (max 5 MB) and stores fallback upload |
| `GET` | `/api/uploads/:fileId` | No | Serves validated uploaded image by sanitized UUID filename |
| `POST` | `/api/agents/image-detective` | Firebase Bearer | Runs Gemini multimodal visual extraction with SHA-256 caching |
| `POST` | `/api/agents/semantic-match` | Firebase Bearer | Blends deterministic and Gemini semantic match analysis |
| `POST` | `/api/agents/verify-ownership` | Firebase Bearer | Evaluates claimant answers against private traits and routes to admin review |
| `GET` | `/api/geocode?address=...` | No | Server-side Google Maps Geocoding proxy avoiding browser CORS errors |

---

## 8. Testing Instructions

Run the complete unit, API integration, and Firestore security-rule test suites:
```bash
npm test
```
Lint TypeScript types and Firestore security rules:
```bash
npm run lint
npm run lint:rules
```

---

## 9. Deployment

1. Build the production frontend bundle:
   ```bash
   npm run build
   ```
2. Start the production Express + static server on port 3000:
   ```bash
   npm start
   ```
3. Ensure `NODE_ENV=production` and environment secrets (`GEMINI_API_KEY`, `VITE_GOOGLE_MAPS_API_KEY`) are configured in the hosting environment, and deploy `firestore.rules` to your Firebase project.

---

## 10. Known Limitations

- **Unauthenticated Sandbox Mode:** Visitors who do not sign in with Google operate inside an interactive **Campus Demo Sandbox** populated with clearly labeled sample records (`isDemo: true`); live Gemini image calls and Firestore persistence require verified Firebase Sign-In.
- **Demo Maps Quota:** When using an AI Studio demo Google Maps key, daily map loads are quota-capped; exceeding quota automatically displays a non-blocking alert banner and falls back to the accessible Campus Report Directory list.
- **Local Upload Fallback:** If Firebase Storage bucket permissions are not yet deployed, `/api/uploads` stores validated images in `.uploads/` on local container storage, which is ephemeral across container restarts.
