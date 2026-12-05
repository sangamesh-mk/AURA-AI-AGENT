import React, { useEffect, useState } from 'react';
import { AlertCircle, ExternalLink, Globe, MailPlus, Search } from 'lucide-react';
import { Prospect, UserProfile } from '../shared/types';
import { auraApi } from '../services/api';

interface ResearchPrefill {
  companyName: string;
  website: string;
  recommendedService?: string;
  triggerKey: number;
}

interface ResearchPageProps {
  profile: UserProfile;
  initialCompany?: ResearchPrefill | null;
  onRefresh: () => Promise<void>;
  onSelectProspect: (prospect: Prospect) => void;
  onOpenOutreach: (prospect: Prospect) => void;
}

export const ResearchPage: React.FC<ResearchPageProps> = ({
  profile,
  initialCompany,
  onRefresh,
  onSelectProspect,
  onOpenOutreach,
}) => {
  const [companyName, setCompanyName] = useState(initialCompany?.companyName || '');
  const [websiteUrl, setWebsiteUrl] = useState(initialCompany?.website || '');
  const [question, setQuestion] = useState('');
  const [recommendedService, setRecommendedService] = useState(
    initialCompany?.recommendedService || profile.services[0] || 'AI automation',
  );
  const [saveAsProspect, setSaveAsProspect] = useState(true);
  const [running, setRunning] = useState(false);
  const [notConfigured, setNotConfigured] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<{
    sourceUrls: string[];
    report: {
      summary: string;
      industry: string;
      verifiedFacts: string[];
      observedSignals: string[];
      aiHypotheses: string[];
    };
    prospect: Prospect | null;
  } | null>(null);

  useEffect(() => {
    if (initialCompany) {
      setCompanyName(initialCompany.companyName || '');
      setWebsiteUrl(initialCompany.website || '');
      if (initialCompany.recommendedService) {
        setRecommendedService(initialCompany.recommendedService);
      }
    }
  }, [initialCompany]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setRunning(true);
    setNotConfigured(null);
    setError(null);
    setResult(null);
    try {
      const res = await auraApi.runResearch({
        companyName,
        websiteUrl,
        question,
        saveAsProspect,
        recommendedService,
      });
      if (!res.configured) {
        setNotConfigured(res.message || 'Olostep is Not Configured.');
      } else if (res.report) {
        setResult({
          sourceUrls: res.sourceUrls || [],
          report: res.report,
          prospect: res.prospect || null,
        });
        if (saveAsProspect) {
          await onRefresh();
        }
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Research request failed.');
    } finally {
      setRunning(false);
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-xl sm:text-2xl font-semibold text-black tracking-tight">
          Web Research (Olostep)
        </h2>
        <p className="text-sm text-neutral-600 mt-1">
          Extract public website content via Olostep, preserve source URLs, and synthesize verified facts and signals with Gemini.
        </p>
      </div>

      <form
        onSubmit={handleSubmit}
        className="p-4 sm:p-6 rounded-xl border border-neutral-200 bg-white space-y-4"
      >
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label htmlFor="res-company" className="block text-xs font-medium text-neutral-700 mb-1">
              Company Name *
            </label>
            <input
              id="res-company"
              required
              value={companyName}
              onChange={(e) => setCompanyName(e.target.value)}
              placeholder="e.g., Razorpay or Kaveri FinOps"
              className="w-full h-10 px-3 rounded-lg border border-neutral-300 bg-white text-black text-sm focus:outline-none focus:ring-2 focus:ring-orange-600"
            />
          </div>
          <div>
            <label htmlFor="res-url" className="block text-xs font-medium text-neutral-700 mb-1">
              Public Website URL (optional — scrapes directly if provided)
            </label>
            <input
              id="res-url"
              value={websiteUrl}
              onChange={(e) => setWebsiteUrl(e.target.value)}
              placeholder="https://example.com"
              className="w-full h-10 px-3 rounded-lg border border-neutral-300 bg-white text-black text-sm focus:outline-none focus:ring-2 focus:ring-orange-600"
            />
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label htmlFor="res-question" className="block text-xs font-medium text-neutral-700 mb-1">
              Research Focus / Question
            </label>
            <input
              id="res-question"
              value={question}
              onChange={(e) => setQuestion(e.target.value)}
              placeholder="Assess onboarding UX, automation gaps, or tech stack..."
              className="w-full h-10 px-3 rounded-lg border border-neutral-300 bg-white text-black text-sm focus:outline-none focus:ring-2 focus:ring-orange-600"
            />
          </div>
          <div>
            <label htmlFor="res-service" className="block text-xs font-medium text-neutral-700 mb-1">
              Service Fit Evaluation
            </label>
            <select
              id="res-service"
              value={recommendedService}
              onChange={(e) => setRecommendedService(e.target.value)}
              className="w-full h-10 px-3 rounded-lg border border-neutral-300 bg-white text-black text-sm focus:outline-none focus:ring-2 focus:ring-orange-600"
            >
              {profile.services.map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-2">
          <label className="inline-flex items-center gap-2 text-xs text-black cursor-pointer">
            <input
              type="checkbox"
              checked={saveAsProspect}
              onChange={(e) => setSaveAsProspect(e.target.checked)}
              className="rounded border-neutral-400 accent-orange-600"
            />
            <span>Save synthesized report to my Prospects database</span>
          </label>
          <button
            type="submit"
            disabled={running}
            className="min-h-[42px] px-5 py-2.5 rounded-lg bg-orange-600 hover:bg-orange-700 disabled:opacity-50 text-white text-xs font-medium inline-flex items-center justify-center gap-2 cursor-pointer whitespace-nowrap"
          >
            <Search className="w-3.5 h-3.5" />
            <span>{running ? 'Researching via Olostep...' : 'Run Web Research'}</span>
          </button>
        </div>
      </form>

      {notConfigured && (
        <div className="p-4 rounded-xl border border-orange-300 bg-orange-50 flex items-start gap-3 text-xs text-black">
          <AlertCircle className="w-4 h-4 text-orange-600 shrink-0 mt-0.5" />
          <span className="break-words">{notConfigured}</span>
        </div>
      )}

      {error && (
        <div className="p-4 rounded-xl border border-orange-400 bg-orange-50 text-xs font-medium text-black break-words">
          {error}
        </div>
      )}

      {result && (
        <div className="p-4 sm:p-6 rounded-xl border border-neutral-200 bg-white space-y-5">
          <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4">
            <div className="min-w-0">
              <h3 className="text-lg font-semibold text-black flex items-center gap-2 break-words">
                <Globe className="w-4 h-4 text-orange-600 shrink-0" />
                <span>Research Report: {companyName}</span>
              </h3>
              <p className="text-sm text-neutral-700 mt-1 break-words">{result.report.summary}</p>
            </div>
            {result.prospect && (
              <div className="flex flex-wrap items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => onOpenOutreach(result.prospect!)}
                  className="min-h-[40px] px-3.5 py-2 rounded-lg bg-orange-600 hover:bg-orange-700 text-white text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                >
                  <MailPlus className="w-3.5 h-3.5" />
                  <span>Outreach</span>
                </button>
                <button
                  type="button"
                  onClick={() => onSelectProspect(result.prospect!)}
                  className="min-h-[40px] px-3.5 py-2 rounded-lg border border-neutral-300 bg-white text-black text-xs font-medium hover:border-orange-600 hover:bg-orange-50 cursor-pointer whitespace-nowrap"
                >
                  Open Prospect Record
                </button>
              </div>
            )}
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div className="p-4 rounded-lg border border-neutral-200 bg-white">
              <p className="text-xs font-semibold text-orange-600 mb-2">
                Verified Facts
              </p>
              {result.report.verifiedFacts.length > 0 ? (
                <ul className="list-disc pl-4 space-y-1 text-xs text-black">
                  {result.report.verifiedFacts.map((f, i) => (
                    <li key={i}>{f}</li>
                  ))}
                </ul>
              ) : (
                <p className="text-xs text-neutral-500">No verified facts returned.</p>
              )}
            </div>
            <div className="p-4 rounded-lg border border-neutral-200 bg-white">
              <p className="text-xs font-semibold text-black mb-2">
                Observed Signals
              </p>
              {result.report.observedSignals.length > 0 ? (
                <ul className="list-disc pl-4 space-y-1 text-xs text-neutral-800">
                  {result.report.observedSignals.map((s, i) => (
                    <li key={i}>{s}</li>
                  ))}
                </ul>
              ) : (
                <p className="text-xs text-neutral-500">No observed signals returned.</p>
              )}
            </div>
            <div className="p-4 rounded-lg border border-orange-200 bg-orange-50/40">
              <p className="text-xs font-semibold text-orange-700 mb-2">
                AI Hypotheses
              </p>
              {result.report.aiHypotheses.length > 0 ? (
                <ul className="list-disc pl-4 space-y-1 text-xs text-neutral-800">
                  {result.report.aiHypotheses.map((h, i) => (
                    <li key={i}>{h}</li>
                  ))}
                </ul>
              ) : (
                <p className="text-xs text-neutral-500">No AI hypotheses returned.</p>
              )}
            </div>
          </div>

          {result.sourceUrls.length > 0 ? (
            <div>
              <p className="text-xs font-semibold text-black mb-1.5">
                Preserved Source URLs
              </p>
              <ul className="space-y-1.5 text-xs">
                {result.sourceUrls.map((u, idx) => (
                  <li key={idx}>
                    <a
                      href={u}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-orange-600 hover:underline inline-flex items-start gap-1.5 break-all"
                    >
                      <ExternalLink className="w-3 h-3 shrink-0 mt-0.5" />
                      <span>{u}</span>
                    </a>
                  </li>
                ))}
              </ul>
            </div>
          ) : (
            <p className="text-xs text-neutral-500">
              No public source URLs were returned for this query. Try providing the Public Website URL directly.
            </p>
          )}
        </div>
      )}
    </div>
  );
};
