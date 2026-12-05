import React, { useEffect, useState } from 'react';
import {
  AlertCircle,
  BookmarkCheck,
  Compass,
  Eye,
  Globe,
  MailPlus,
  Plus,
  SlidersHorizontal,
} from 'lucide-react';
import {
  DEFAULT_SCORING_WEIGHTS,
  OUTREACH_STATUS_LABELS,
  Prospect,
  ScoringWeights,
  UserProfile,
} from '../shared/types';
import { auraApi } from '../services/api';

interface OpportunityPageProps {
  profile: UserProfile;
  prospects: Prospect[];
  onRefresh: () => Promise<void>;
  onSelectProspect: (prospect: Prospect) => void;
  onOpenOutreach: (prospect: Prospect) => void;
  onResearchCompany: (prospect: Prospect) => void;
}

export const OpportunityPage: React.FC<OpportunityPageProps> = ({
  profile,
  prospects,
  onRefresh,
  onSelectProspect,
  onOpenOutreach,
  onResearchCompany,
}) => {
  const [country, setCountry] = useState('India');
  const [region, setRegion] = useState('');
  const [industry, setIndustry] = useState('');
  const [companySize, setCompanySize] = useState('');
  const [keywords, setKeywords] = useState('');
  const [recommendedService, setRecommendedService] = useState(
    profile.services[0] || 'AI automation',
  );
  const [limit, setLimit] = useState(5);
  const [searching, setSearching] = useState(false);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [notConfiguredMsg, setNotConfiguredMsg] = useState<string | null>(null);

  const [showWeights, setShowWeights] = useState(false);
  const [weights, setWeights] = useState<ScoringWeights>(profile.scoringWeights);
  const [customService, setCustomService] = useState('');
  const [savingWeights, setSavingWeights] = useState(false);
  const [savingProspectId, setSavingProspectId] = useState<string | null>(null);
  const [savedNoticeId, setSavedNoticeId] = useState<string | null>(null);

  useEffect(() => {
    setWeights(profile.scoringWeights);
  }, [profile.scoringWeights]);

  const handleDiscover = async (e: React.FormEvent) => {
    e.preventDefault();
    setSearching(true);
    setStatusMsg(null);
    setNotConfiguredMsg(null);
    try {
      const res = await auraApi.discoverOpportunities({
        country,
        region,
        industry,
        companySize,
        keywords,
        recommendedService,
        limit,
      });
      if (!res.configured) {
        setNotConfiguredMsg(res.message || 'Crustdata is Not Configured.');
      } else {
        setStatusMsg(
          `Discovered and scored ${res.discovered.length} company record(s) (~${res.creditsEstimated ?? 0} Crustdata credits).`,
        );
        await onRefresh();
      }
    } catch (err) {
      setNotConfiguredMsg(err instanceof Error ? err.message : 'Discovery failed.');
    } finally {
      setSearching(false);
    }
  };

  const handleSaveProspect = async (p: Prospect) => {
    setSavingProspectId(p.id);
    try {
      await auraApi.updateProspect(p.id, { isSample: false });
      setSavedNoticeId(p.id);
      await onRefresh();
      setStatusMsg(`Saved ${p.companyName} to your Prospects pipeline.`);
    } finally {
      setSavingProspectId(null);
    }
  };

  const handleSaveWeights = async () => {
    setSavingWeights(true);
    try {
      await auraApi.updateMe({ scoringWeights: weights });
      await onRefresh();
      setStatusMsg('Updated custom scoring weights and recalculated all prospect scores.');
    } finally {
      setSavingWeights(false);
    }
  };

  const handleAddService = async () => {
    const trimmed = customService.trim();
    if (!trimmed) return;
    if (profile.services.includes(trimmed)) return;
    const next = [...profile.services, trimmed];
    await auraApi.updateMe({ services: next });
    setCustomService('');
    setRecommendedService(trimmed);
    await onRefresh();
  };

  const sortedProspects = [...prospects].sort((a, b) => b.score - a.score);

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div className="min-w-0">
          <h2 className="text-xl sm:text-2xl font-semibold text-black tracking-tight">
            Opportunity Discovery (Crustdata)
          </h2>
          <p className="text-sm text-neutral-600 mt-1">
            Discover target companies via Crustdata, evaluate service fit with transparent weights, and inspect evidence reports.
          </p>
        </div>
        <button
          type="button"
          onClick={() => setShowWeights((v) => !v)}
          className="min-h-[40px] px-4 py-2 rounded-lg border border-neutral-300 bg-white text-xs font-medium text-black hover:border-orange-600 hover:bg-orange-50 inline-flex items-center justify-center gap-2 cursor-pointer whitespace-nowrap self-start sm:self-auto"
        >
          <SlidersHorizontal className="w-3.5 h-3.5 text-orange-600" />
          <span>{showWeights ? 'Hide Scoring Weights' : 'Customize Scoring Weights'}</span>
        </button>
      </div>

      {/* Customizable Scoring Weights & Custom Services */}
      {showWeights && (
        <div className="p-4 sm:p-6 rounded-xl border border-neutral-200 bg-white space-y-6">
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <div>
              <h3 className="text-sm font-semibold text-black mb-3">
                Prospect-Fit Scoring Weights
              </h3>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {(Object.keys(weights) as Array<keyof ScoringWeights>).map((key) => (
                  <div key={key}>
                    <label htmlFor={`weight-${key}`} className="block text-xs text-neutral-600 mb-1">
                      {key}
                    </label>
                    <input
                      id={`weight-${key}`}
                      type="number"
                      min={0}
                      max={100}
                      value={weights[key]}
                      onChange={(e) => setWeights({ ...weights, [key]: Number(e.target.value) })}
                      className="w-full h-10 px-3 rounded-lg border border-neutral-300 bg-white text-black font-mono tabular-nums text-xs focus:outline-none focus:ring-2 focus:ring-orange-600"
                    />
                  </div>
                ))}
              </div>
              <div className="mt-4 flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={handleSaveWeights}
                  disabled={savingWeights}
                  className="min-h-[40px] px-4 py-2 rounded-lg bg-orange-600 hover:bg-orange-700 text-white text-xs font-medium cursor-pointer"
                >
                  {savingWeights ? 'Recalculating...' : 'Apply & Recalculate Scores'}
                </button>
                <button
                  type="button"
                  onClick={() => setWeights(DEFAULT_SCORING_WEIGHTS)}
                  className="min-h-[40px] px-3 py-2 rounded-lg border border-neutral-300 bg-white text-xs font-medium text-black hover:bg-orange-50 cursor-pointer"
                >
                  Reset Defaults
                </button>
              </div>
            </div>

            <div>
              <h3 className="text-sm font-semibold text-black mb-3">
                Your Offered Services
              </h3>
              <div className="flex flex-wrap gap-2 mb-3 text-xs text-neutral-700">
                {profile.services.map((s, idx) => (
                  <span key={s}>
                    {s}
                    {idx < profile.services.length - 1 && <span className="text-neutral-400 mx-1.5">·</span>}
                  </span>
                ))}
              </div>
              <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
                <label htmlFor="custom-service-input" className="sr-only">
                  Add custom service
                </label>
                <input
                  id="custom-service-input"
                  type="text"
                  value={customService}
                  onChange={(e) => setCustomService(e.target.value)}
                  placeholder="Add custom service (e.g., Shopify Migration)"
                  className="flex-1 min-w-0 h-10 px-3 rounded-lg border border-neutral-300 bg-white text-black text-xs focus:outline-none focus:ring-2 focus:ring-orange-600"
                />
                <button
                  type="button"
                  onClick={handleAddService}
                  className="min-h-[40px] px-3.5 rounded-lg border border-neutral-300 bg-white text-black text-xs font-medium inline-flex items-center justify-center gap-1 cursor-pointer hover:border-orange-600 hover:bg-orange-50 shrink-0"
                >
                  <Plus className="w-3.5 h-3.5 text-orange-600" />
                  <span>Add</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Search Criteria Form */}
      <form
        onSubmit={handleDiscover}
        className="p-4 sm:p-6 rounded-xl border border-neutral-200 bg-white space-y-4"
      >
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          <div>
            <label htmlFor="opp-country" className="block text-xs font-medium text-neutral-700 mb-1">
              Country
            </label>
            <input
              id="opp-country"
              type="text"
              value={country}
              onChange={(e) => setCountry(e.target.value)}
              placeholder="India, United States, Germany..."
              className="w-full h-10 px-3 rounded-lg border border-neutral-300 bg-white text-black text-sm focus:outline-none focus:ring-2 focus:ring-orange-600"
            />
          </div>
          <div>
            <label htmlFor="opp-region" className="block text-xs font-medium text-neutral-700 mb-1">
              City or Region
            </label>
            <input
              id="opp-region"
              type="text"
              value={region}
              onChange={(e) => setRegion(e.target.value)}
              placeholder="Bengaluru, Austin, London..."
              className="w-full h-10 px-3 rounded-lg border border-neutral-300 bg-white text-black text-sm focus:outline-none focus:ring-2 focus:ring-orange-600"
            />
          </div>
          <div>
            <label htmlFor="opp-industry" className="block text-xs font-medium text-neutral-700 mb-1">
              Industry
            </label>
            <input
              id="opp-industry"
              type="text"
              value={industry}
              onChange={(e) => setIndustry(e.target.value)}
              placeholder="FinTech, SaaS, Healthcare..."
              className="w-full h-10 px-3 rounded-lg border border-neutral-300 bg-white text-black text-sm focus:outline-none focus:ring-2 focus:ring-orange-600"
            />
          </div>
          <div>
            <label htmlFor="opp-service" className="block text-xs font-medium text-neutral-700 mb-1">
              Service Offered
            </label>
            <select
              id="opp-service"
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
          <div>
            <label htmlFor="opp-keywords" className="block text-xs font-medium text-neutral-700 mb-1">
              Keywords / Tech Stack
            </label>
            <input
              id="opp-keywords"
              type="text"
              value={keywords}
              onChange={(e) => setKeywords(e.target.value)}
              placeholder="B2B onboarding, legacy portal, automation..."
              className="w-full h-10 px-3 rounded-lg border border-neutral-300 bg-white text-black text-sm focus:outline-none focus:ring-2 focus:ring-orange-600"
            />
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label htmlFor="opp-size" className="block text-xs font-medium text-neutral-700 mb-1">
                Company Size
              </label>
              <input
                id="opp-size"
                type="text"
                value={companySize}
                onChange={(e) => setCompanySize(e.target.value)}
                placeholder="10-100"
                className="w-full h-10 px-3 rounded-lg border border-neutral-300 bg-white text-black text-sm focus:outline-none focus:ring-2 focus:ring-orange-600"
              />
            </div>
            <div>
              <label htmlFor="opp-limit" className="block text-xs font-medium text-neutral-700 mb-1">
                Max Results
              </label>
              <input
                id="opp-limit"
                type="number"
                min={1}
                max={15}
                value={limit}
                onChange={(e) => setLimit(Number(e.target.value))}
                className="w-full h-10 px-3 rounded-lg border border-neutral-300 bg-white text-black font-mono tabular-nums text-sm focus:outline-none focus:ring-2 focus:ring-orange-600"
              />
            </div>
          </div>
        </div>

        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-2">
          <p className="text-xs text-neutral-600">
            Live discovery calls Crustdata Company Search API and consumes up to {limit} API credits.
          </p>
          <button
            type="submit"
            disabled={searching}
            className="min-h-[42px] px-5 py-2.5 rounded-lg bg-orange-600 hover:bg-orange-700 disabled:opacity-50 text-white text-xs font-medium inline-flex items-center justify-center gap-2 cursor-pointer whitespace-nowrap"
          >
            <Compass className="w-4 h-4" />
            <span>{searching ? 'Querying Crustdata...' : 'Run Discovery'}</span>
          </button>
        </div>
      </form>

      {notConfiguredMsg && (
        <div className="p-4 rounded-xl border border-orange-300 bg-orange-50 flex items-start gap-3 text-xs text-black">
          <AlertCircle className="w-4 h-4 text-orange-600 shrink-0 mt-0.5" />
          <span className="break-words">{notConfiguredMsg}</span>
        </div>
      )}

      {statusMsg && (
        <div className="p-4 rounded-xl border border-orange-300 bg-orange-50 text-xs font-medium text-black break-words">
          {statusMsg}
        </div>
      )}

      {/* Ranked Opportunity Table + Mobile Cards */}
      <div className="rounded-xl border border-neutral-200 bg-white overflow-hidden">
        <div className="px-4 sm:px-6 py-4 border-b border-neutral-200 flex flex-col sm:flex-row sm:items-center justify-between gap-1">
          <h3 className="text-sm font-semibold text-black">
            Ranked Opportunity Pipeline ({sortedProspects.length})
          </h3>
          <span className="text-xs text-neutral-600">
            Select a company to inspect fit breakdown, research, or launch outreach
          </span>
        </div>

        {/* Mobile Cards */}
        <div className="md:hidden divide-y divide-neutral-200">
          {sortedProspects.map((p) => (
            <div key={p.id} className="p-4 space-y-3">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0 flex-1">
                  <button
                    type="button"
                    onClick={() => onSelectProspect(p)}
                    className="text-left text-sm font-semibold text-black hover:text-orange-600 cursor-pointer break-words"
                  >
                    {p.companyName}
                  </button>
                  <p className="text-xs text-neutral-600 truncate mt-0.5">
                    {p.website || 'No website recorded'}
                    {p.isSample ? ' · Sample' : ''}
                  </p>
                </div>
                <span className="px-2.5 py-1 rounded-md bg-orange-50 border border-orange-200 font-mono tabular-nums text-xs font-semibold text-orange-700 shrink-0">
                  {p.score} Fit
                </span>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-neutral-700">
                <span className="truncate">
                  {p.industry || '—'} · {p.location || p.country || '—'}
                </span>
                <span className="font-medium text-orange-600 shrink-0">
                  {OUTREACH_STATUS_LABELS[p.outreachStatus] || 'Not Contacted'}
                </span>
              </div>

              {p.recommendedService && (
                <p className="text-xs text-neutral-600">
                  Recommended: <span className="text-black font-medium">{p.recommendedService}</span>
                </p>
              )}

              <div className="grid grid-cols-2 gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => onSelectProspect(p)}
                  aria-label={`View Details for ${p.companyName}`}
                  className="min-h-[40px] px-3 py-2 rounded-lg border border-neutral-300 bg-white text-black hover:border-orange-600 hover:bg-orange-50 text-xs font-medium inline-flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <Eye className="w-3.5 h-3.5 text-orange-600 shrink-0" />
                  <span>View Details</span>
                </button>
                <button
                  type="button"
                  onClick={() => onResearchCompany(p)}
                  aria-label={`Research ${p.companyName}`}
                  className="min-h-[40px] px-3 py-2 rounded-lg border border-neutral-300 bg-white text-black hover:border-orange-600 hover:bg-orange-50 text-xs font-medium inline-flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <Globe className="w-3.5 h-3.5 text-orange-600 shrink-0" />
                  <span>Research</span>
                </button>
                <button
                  type="button"
                  onClick={() => onOpenOutreach(p)}
                  aria-label={`Outreach to ${p.companyName}`}
                  className="min-h-[40px] px-3 py-2 rounded-lg bg-orange-600 hover:bg-orange-700 text-white text-xs font-medium inline-flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <MailPlus className="w-3.5 h-3.5 shrink-0" />
                  <span>Outreach</span>
                </button>
                <button
                  type="button"
                  onClick={() => handleSaveProspect(p)}
                  disabled={savingProspectId === p.id}
                  aria-label={p.isSample ? `Save Prospect ${p.companyName}` : `${p.companyName} Saved`}
                  className="min-h-[40px] px-3 py-2 rounded-lg border border-neutral-300 bg-white text-black hover:border-orange-600 hover:bg-orange-50 text-xs font-medium inline-flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <BookmarkCheck className="w-3.5 h-3.5 text-orange-600 shrink-0" />
                  <span>
                    {savingProspectId === p.id
                      ? 'Saving...'
                      : savedNoticeId === p.id || !p.isSample
                        ? 'Saved'
                        : 'Save Prospect'}
                  </span>
                </button>
              </div>
            </div>
          ))}
        </div>

        {/* Desktop Table */}
        <div className="hidden md:block overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-neutral-200 text-xs text-neutral-600 bg-neutral-50">
                <th className="py-3 px-6 font-medium">Company</th>
                <th className="py-3 px-4 font-medium">Sector &amp; Region</th>
                <th className="py-3 px-4 font-medium">Recommended Service</th>
                <th className="py-3 px-4 font-medium">Outreach</th>
                <th className="py-3 px-4 font-medium text-right">Fit Score</th>
                <th className="py-3 px-6 font-medium text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-neutral-200 text-sm">
              {sortedProspects.map((p) => (
                <tr
                  key={p.id}
                  className="hover:bg-orange-50/40 transition-colors"
                >
                  <td className="py-3.5 px-6">
                    <button
                      type="button"
                      onClick={() => onSelectProspect(p)}
                      className="text-left font-medium text-black hover:text-orange-600 cursor-pointer"
                    >
                      {p.companyName}
                    </button>
                    <p className="text-xs text-neutral-600 truncate max-w-xs">
                      {p.website || 'No website recorded'}
                      {p.isSample ? ' · Sample' : ''}
                    </p>
                  </td>
                  <td className="py-3.5 px-4 text-xs text-neutral-700">
                    {p.industry || '—'} · {p.location || p.country || '—'}
                  </td>
                  <td className="py-3.5 px-4 text-xs text-black">
                    {p.recommendedService || '—'}
                  </td>
                  <td className="py-3.5 px-4 text-xs font-medium text-orange-600 whitespace-nowrap">
                    {OUTREACH_STATUS_LABELS[p.outreachStatus] || 'Not Contacted'}
                  </td>
                  <td className="py-3.5 px-4 text-right font-mono tabular-nums font-semibold text-black">
                    {p.score}
                  </td>
                  <td className="py-3.5 px-6 text-right">
                    <div className="inline-flex flex-wrap items-center justify-end gap-1.5">
                      <button
                        type="button"
                        onClick={() => onSelectProspect(p)}
                        aria-label={`View Details for ${p.companyName}`}
                        className="px-2.5 py-1.5 rounded-lg border border-neutral-300 bg-white text-black hover:border-orange-600 hover:bg-orange-50 text-xs font-medium inline-flex items-center gap-1 cursor-pointer whitespace-nowrap"
                      >
                        <Eye className="w-3.5 h-3.5 text-orange-600" />
                        <span>View Details</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => onResearchCompany(p)}
                        aria-label={`Research ${p.companyName}`}
                        className="px-2.5 py-1.5 rounded-lg border border-neutral-300 bg-white text-black hover:border-orange-600 hover:bg-orange-50 text-xs font-medium inline-flex items-center gap-1 cursor-pointer whitespace-nowrap"
                      >
                        <Globe className="w-3.5 h-3.5 text-orange-600" />
                        <span>Research</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => onOpenOutreach(p)}
                        aria-label={`Outreach to ${p.companyName}`}
                        className="px-3 py-1.5 rounded-lg bg-orange-600 hover:bg-orange-700 text-white text-xs font-medium inline-flex items-center gap-1 cursor-pointer whitespace-nowrap"
                      >
                        <MailPlus className="w-3.5 h-3.5" />
                        <span>Outreach</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => handleSaveProspect(p)}
                        disabled={savingProspectId === p.id}
                        aria-label={p.isSample ? `Save Prospect ${p.companyName}` : `${p.companyName} Saved`}
                        className="px-2.5 py-1.5 rounded-lg border border-neutral-300 bg-white text-black hover:border-orange-600 hover:bg-orange-50 text-xs font-medium inline-flex items-center gap-1 cursor-pointer whitespace-nowrap"
                      >
                        <BookmarkCheck className="w-3.5 h-3.5 text-orange-600" />
                        <span>
                          {savingProspectId === p.id
                            ? 'Saving...'
                            : savedNoticeId === p.id || !p.isSample
                              ? 'Saved'
                              : 'Save Prospect'}
                        </span>
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
