import { ArrowRight, CheckCircle2, MapPin, ShieldCheck, Sparkles } from 'lucide-react';
import { SmartImage } from './SmartImage';

interface LandingPageProps {
  onEnterWorkspace: (view?: string) => void;
  onGoogleSignIn: () => void;
  isSigningIn: boolean;
  authError: string | null;
}

const PIPELINE_STEPS = [
  {
    num: '01.',
    title: 'Image Detective Agent',
    desc: 'Gemini multimodal analysis extracts visible object types, colors, distinguishing marks, and accessories without inventing unseen details or exposing personal IDs.',
  },
  {
    num: '02.',
    title: 'Semantic Matching Agent',
    desc: 'Combines deterministic attribute weighting with semantic text comparison across descriptions, brands, and visual metadata to rank candidate matches.',
  },
  {
    num: '03.',
    title: 'Location Intelligence Agent',
    desc: 'Computes campus walking distances with Haversine math and snaps public map pins to approximate building zones to protect personal privacy.',
  },
  {
    num: '04.',
    title: 'Ownership Verification Agent',
    desc: 'Generates item-specific challenge questions from isolated private intake notes and flags inconsistent answers for campus administrator review.',
  },
  {
    num: '05.',
    title: 'Notification Agent',
    desc: 'Dispatches deduplicated in-app alerts on new matches, verification challenges, admin review updates, and handover readiness.',
  },
  {
    num: '06.',
    title: 'Recovery Coordinator Agent',
    desc: 'Tracks verification approvals, issues single-use handover codes, and closes cases only after authorized dual-party or admin confirmation.',
  },
];

export function LandingPage({
  onEnterWorkspace,
  onGoogleSignIn,
  isSigningIn,
  authError,
}: LandingPageProps) {
  return (
    <div className="min-h-screen bg-white text-slate-900 flex flex-col">
      <a
        href="#top"
        className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-50 focus:px-4 focus:py-2 focus:bg-blue-700 focus:text-white focus:rounded-lg focus:text-sm focus:font-semibold"
      >
        Skip to main content
      </a>
      {/* Top Bar Contract: 3 zones separated by gap-8 */}
      <header className="border-b border-slate-200 bg-white/95 backdrop-blur sticky top-0 z-30">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 py-3.5 sm:py-4 flex items-center justify-between gap-3 md:gap-8">
          <a
            href="#top"
            className="text-base sm:text-lg font-display font-bold tracking-tight text-slate-900 truncate min-w-0 sm:whitespace-nowrap"
          >
            The Lost &amp; Found Detective
          </a>

          <nav
            aria-label="Primary"
            className="hidden md:flex items-center gap-6 text-sm font-medium text-slate-600"
          >
            <a
              href="#pipeline"
              className="hover:text-slate-900 hover:underline underline-offset-4 transition-colors whitespace-nowrap shrink-0"
            >
              Multi-Agent Pipeline
            </a>
            <a
              href="#map-preview"
              className="hover:text-slate-900 hover:underline underline-offset-4 transition-colors whitespace-nowrap shrink-0"
            >
              Campus Map
            </a>
            <a
              href="#security"
              className="hover:text-slate-900 hover:underline underline-offset-4 transition-colors whitespace-nowrap shrink-0"
            >
              Privacy &amp; Security
            </a>
          </nav>

          <div className="flex items-center gap-3 shrink-0">
            <button
              type="button"
              onClick={() => onEnterWorkspace('dashboard')}
              className="px-3 sm:px-4 py-2 text-xs font-semibold text-white bg-blue-700 rounded-lg hover:bg-blue-800 transition-colors whitespace-nowrap shrink-0"
            >
              Open Workspace
            </button>
          </div>
        </div>
      </header>

      <main id="top" tabIndex={-1} className="flex-1">
        {/* Hero Split */}
        <section className="max-w-7xl mx-auto px-6 py-12 lg:py-20">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 items-stretch">
            <div className="lg:col-span-6 flex flex-col justify-center">
              <p className="text-xs font-medium text-blue-700 tracking-wide mb-3">
                Campus Recovery Platform · Multimodal AI &amp; Spatial Matching
              </p>
              <h1
                className="font-display font-bold text-slate-900 tracking-tight leading-[1.08]"
                style={{ fontSize: 'clamp(2.25rem, 4vw, 3.5rem)', textWrap: 'balance' }}
              >
                Find What Matters. Recover What Belongs.
              </h1>
              <p className="mt-5 text-base text-slate-600 leading-relaxed max-w-xl">
                Report lost or found campus belongings in seconds. Six coordinated detective agents
                analyze photographs, compare semantic clues, map approximate campus zones, and
                verify true ownership before any item changes hands.
              </p>

              <div className="mt-8 flex flex-wrap items-center gap-4">
                <button
                  type="button"
                  onClick={() => onEnterWorkspace('dashboard')}
                  className="inline-flex items-center gap-2 px-5 py-3 bg-slate-900 text-white text-sm font-semibold rounded-lg hover:bg-slate-800 transition-colors whitespace-nowrap"
                >
                  Launch Detective Workspace
                  <ArrowRight className="w-4 h-4" aria-hidden="true" />
                </button>
                <button
                  type="button"
                  onClick={onGoogleSignIn}
                  disabled={isSigningIn}
                  aria-busy={isSigningIn}
                  className="inline-flex items-center gap-2 px-5 py-3 bg-white text-slate-800 border border-slate-300 text-sm font-semibold rounded-lg hover:bg-slate-50 transition-colors whitespace-nowrap disabled:opacity-60 disabled:cursor-not-allowed"
                >
                  {isSigningIn ? 'Signing in...' : 'Sign In with Google'}
                </button>
              </div>

              {authError && (
                <p className="mt-3 text-xs text-red-700" role="alert">
                  {authError}
                </p>
              )}

              <div className="mt-8 pt-6 border-t border-slate-200 grid grid-cols-1 sm:grid-cols-3 gap-4 text-xs text-slate-600">
                <div>
                  <div className="font-semibold text-slate-900">6 Specialized Agents</div>
                  <div className="mt-0.5">Vision to verified handover</div>
                </div>
                <div>
                  <div className="font-semibold text-slate-900">Zero Secret Leaks</div>
                  <div className="mt-0.5">Isolated verification notes</div>
                </div>
                <div>
                  <div className="font-semibold text-slate-900">Interactive Map</div>
                  <div className="mt-0.5">Zone-rounded privacy pins</div>
                </div>
              </div>
            </div>

            <div className="lg:col-span-6">
              <div className="h-full min-h-[320px] rounded-xl overflow-hidden border border-slate-200 bg-slate-100">
                <SmartImage
                  src="/src/assets/images/hero_campus_commons_1796884588530.jpg"
                  alt="University campus commons and library walkway in morning light"
                  className="w-full h-full object-cover"
                />
              </div>
            </div>
          </div>
        </section>

        {/* Multi-Agent Pipeline Section */}
        <section id="pipeline" className="border-t border-slate-200 bg-slate-50 py-16">
          <div className="max-w-7xl mx-auto px-6">
            <div className="max-w-2xl mb-10">
              <h2 className="text-2xl lg:text-3xl font-display font-semibold text-slate-900">
                Six-Agent Investigation Pipeline
              </h2>
              <p className="mt-2 text-sm text-slate-600">
                Every submission moves through deterministic checks and structured Gemini analysis
                with strict boundaries: AI assists matching, never unilateral handover approval.
              </p>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
              {PIPELINE_STEPS.map((step) => (
                <article
                  key={step.num}
                  className="bg-white border border-slate-200 rounded-xl p-6 flex flex-col justify-between"
                >
                  <div>
                    <div className="text-xs font-mono font-medium text-blue-700 mb-2">
                      {step.num}
                    </div>
                    <h3 className="text-base font-semibold text-slate-900">{step.title}</h3>
                    <p className="mt-2 text-sm text-slate-600 leading-relaxed">{step.desc}</p>
                  </div>
                </article>
              ))}
            </div>
          </div>
        </section>

        {/* Map & Security Proof Section */}
        <section id="map-preview" className="border-t border-slate-200 bg-white py-16">
          <div className="max-w-7xl mx-auto px-6 grid grid-cols-1 lg:grid-cols-12 gap-8 items-center">
            <div className="lg:col-span-6 space-y-4">
              <h2 className="text-2xl font-display font-semibold text-slate-900">
                Spatial Campus Awareness Without Exposing Private Storage
              </h2>
              <p className="text-sm text-slate-600 leading-relaxed">
                Color-coded Google Maps Advanced Markers separate lost reports (orange), found items
                (green), potential matches (blue), and completed recoveries (grey). Found storage
                locker locations remain hidden until ownership is verified.
              </p>
              <ul className="space-y-2 text-sm text-slate-700">
                <li className="flex items-start gap-2.5">
                  <MapPin className="w-4 h-4 text-blue-700 mt-0.5 shrink-0" aria-hidden="true" />
                  <span>Browser geolocation with explicit permission or manual zone selection</span>
                </li>
                <li className="flex items-start gap-2.5">
                  <Sparkles className="w-4 h-4 text-blue-700 mt-0.5 shrink-0" aria-hidden="true" />
                  <span>
                    Explainable 6-factor weighted match scoring with transparent breakdowns
                  </span>
                </li>
                <li className="flex items-start gap-2.5">
                  <ShieldCheck
                    className="w-4 h-4 text-blue-700 mt-0.5 shrink-0"
                    aria-hidden="true"
                  />
                  <span>WCAG 2.2 AA accessible report directory alongside the interactive map</span>
                </li>
              </ul>
            </div>

            <div
              id="security"
              className="lg:col-span-6 bg-slate-900 text-slate-100 rounded-xl p-8 space-y-4"
            >
              <h3 className="text-lg font-display font-semibold text-white">
                Security-First Ownership Architecture
              </h3>
              <p className="text-sm text-slate-300 leading-relaxed">
                Private verification answers, contact details, and storage desk lockers are stored
                in isolated Firestore subcollections readable only by the report creator or verified
                campus safety administrators.
              </p>
              <div className="pt-2 space-y-2.5 text-sm text-slate-200">
                <div className="flex items-center gap-2">
                  <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" aria-hidden="true" />
                  <span>Server-side Gemini API execution with prompt-injection delimiters</span>
                </div>
                <div className="flex items-center gap-2">
                  <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" aria-hidden="true" />
                  <span>SHA-256 image deduplication and magic-byte upload validation</span>
                </div>
                <div className="flex items-center gap-2">
                  <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" aria-hidden="true" />
                  <span>Role-based admin review queue with immutable audit logging</span>
                </div>
              </div>
              <div className="pt-4">
                <button
                  type="button"
                  onClick={() => onEnterWorkspace('report-lost')}
                  className="px-4 py-2.5 bg-blue-700 hover:bg-blue-600 text-white text-sm font-semibold rounded-lg transition-colors focus:outline-none focus:ring-2 focus:ring-blue-400"
                >
                  File a Report Now
                </button>
              </div>
            </div>
          </div>
        </section>
      </main>

      <footer className="border-t border-slate-200 bg-slate-50 py-6">
        <div className="max-w-7xl mx-auto px-6 flex flex-wrap items-center justify-between gap-4 text-xs text-slate-600">
          <span>The Lost &amp; Found Detective · Campus Property Recovery Platform</span>
          <span>Google Maps &amp; Firebase Protected · Built for Campus Safety</span>
        </div>
      </footer>
    </div>
  );
}
