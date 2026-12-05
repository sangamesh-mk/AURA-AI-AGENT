import React, { useState } from 'react';
import { Compass, Globe, MessageSquare, ShieldCheck } from 'lucide-react';

interface AuthScreenProps {
  onGoogleSignIn: () => Promise<void>;
  onSandboxSignIn: () => Promise<void>;
  error: string | null;
}

export const AuthScreen: React.FC<AuthScreenProps> = ({
  onGoogleSignIn,
  onSandboxSignIn,
  error,
}) => {
  const [loadingMode, setLoadingMode] = useState<'google' | 'sandbox' | null>(null);

  const handleGoogle = async () => {
    setLoadingMode('google');
    try {
      await onGoogleSignIn();
    } finally {
      setLoadingMode(null);
    }
  };

  const handleSandbox = async () => {
    setLoadingMode('sandbox');
    try {
      await onSandboxSignIn();
    } finally {
      setLoadingMode(null);
    }
  };

  return (
    <div className="min-h-screen bg-neutral-50 text-black flex items-center justify-center p-4 sm:p-6">
      <div className="w-full max-w-4xl grid grid-cols-1 lg:grid-cols-12 border border-neutral-200 rounded-xl bg-white overflow-hidden">
        <div className="lg:col-span-7 p-5 sm:p-8 lg:p-10 flex flex-col justify-between border-b lg:border-b-0 lg:border-r border-neutral-200">
          <div>
            <p className="text-xs font-semibold tracking-wide text-orange-600 mb-3">
              AURA Workspace
            </p>
            <h1 className="text-2xl sm:text-3xl lg:text-4xl font-semibold tracking-tight text-black leading-tight mb-4">
              Unified AI research, company discovery, and web intelligence
            </h1>
            <p className="text-sm text-neutral-700 leading-relaxed mb-6 sm:mb-8">
              Discover high-fit B2B prospects with Crustdata, extract live website facts via Olostep, and synthesize clear insights using Google Gemini.
            </p>

            <div className="space-y-4">
              <div className="flex items-start gap-3">
                <MessageSquare className="w-4 h-4 text-orange-600 mt-1 shrink-0" />
                <div>
                  <p className="text-sm font-medium text-black">
                    Gemini AI Assistant &amp; Tool Orchestration
                  </p>
                  <p className="text-xs text-neutral-600">
                    Answers general questions directly and invokes connected live search and scoring tools on demand.
                  </p>
                </div>
              </div>
              <div className="flex items-start gap-3">
                <Compass className="w-4 h-4 text-orange-600 mt-1 shrink-0" />
                <div>
                  <p className="text-sm font-medium text-black">
                    Crustdata Opportunity Discovery
                  </p>
                  <p className="text-xs text-neutral-600">
                    Search verified company profiles by country, industry, and keywords with transparent 0–100 fit scoring.
                  </p>
                </div>
              </div>
              <div className="flex items-start gap-3">
                <Globe className="w-4 h-4 text-orange-600 mt-1 shrink-0" />
                <div>
                  <p className="text-sm font-medium text-black">
                    Olostep Web Research
                  </p>
                  <p className="text-xs text-neutral-600">
                    Scrape public websites and web search results with preserved source URLs and separated facts vs. hypotheses.
                  </p>
                </div>
              </div>
              <div className="flex items-start gap-3">
                <ShieldCheck className="w-4 h-4 text-orange-600 mt-1 shrink-0" />
                <div>
                  <p className="text-sm font-medium text-black">
                    Private Per-Account Workspace
                  </p>
                  <p className="text-xs text-neutral-600">
                    Encrypted API credentials and isolated prospect records per user account.
                  </p>
                </div>
              </div>
            </div>
          </div>

          <footer className="text-xs text-neutral-600 mt-6 sm:mt-8">
            Developed by <span className="font-semibold text-orange-600">Sangamesh MK</span> · Powered by Google Gemini, Crustdata &amp; Olostep
          </footer>
        </div>

        <div className="lg:col-span-5 p-5 sm:p-8 lg:p-10 flex flex-col justify-center bg-orange-50/40">
          <h2 className="text-xl font-semibold text-black mb-2">
            Sign in to AURA
          </h2>
          <p className="text-xs text-neutral-700 mb-6 leading-relaxed">
            Use Google Sign-In to isolate your private workspace, or launch immediately in the local preview sandbox.
          </p>

          {error && (
            <div className="mb-4 p-3 rounded-lg border border-orange-300 bg-orange-50 text-xs text-black font-medium break-words">
              {error}
            </div>
          )}

          <button
            type="button"
            onClick={handleSandbox}
            disabled={loadingMode !== null}
            className="w-full min-h-[44px] py-2.5 px-4 rounded-lg bg-orange-600 hover:bg-orange-700 disabled:opacity-60 text-sm font-medium text-white transition-colors cursor-pointer whitespace-normal text-center leading-snug mb-3"
          >
            {loadingMode === 'sandbox' ? 'Starting Sandbox...' : 'Continue in Local Preview Sandbox'}
          </button>

          <div className="relative my-3 flex items-center">
            <div className="flex-grow border-t border-neutral-200" />
            <span className="mx-3 text-xs text-neutral-500">or</span>
            <div className="flex-grow border-t border-neutral-200" />
          </div>

          <button
            type="button"
            onClick={handleGoogle}
            disabled={loadingMode !== null}
            className="gsi-material-button w-full"
          >
            <div className="gsi-material-button-content-wrapper">
              <div className="gsi-material-button-icon">
                <svg version="1.1" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 48 48" style={{ display: 'block' }}>
                  <path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z" />
                  <path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z" />
                  <path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z" />
                  <path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z" />
                </svg>
              </div>
              <span className="gsi-material-button-contents">
                {loadingMode === 'google' ? 'Signing in...' : 'Sign in with Google'}
              </span>
            </div>
          </button>

          <p className="text-xs text-neutral-600 mt-4 leading-relaxed">
            Sandbox mode starts an isolated local session with live Gemini, Crustdata, and Olostep tools.
          </p>
        </div>
      </div>
    </div>
  );
};
