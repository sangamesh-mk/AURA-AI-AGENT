import React, { useState } from 'react';
import { Download, Eye, MailPlus, Plus, Search, Trash2, X } from 'lucide-react';
import { OUTREACH_STATUS_LABELS, Prospect, UserProfile } from '../shared/types';
import { auraApi } from '../services/api';

interface ProspectsPageProps {
  profile: UserProfile;
  prospects: Prospect[];
  onRefresh: () => Promise<void>;
  onSelectProspect: (prospect: Prospect) => void;
  onOpenOutreach: (prospect: Prospect) => void;
}

export const ProspectsPage: React.FC<ProspectsPageProps> = ({
  profile,
  prospects,
  onRefresh,
  onSelectProspect,
  onOpenOutreach,
}) => {
  const [search, setSearch] = useState('');
  const [sortBy, setSortBy] = useState<'score' | 'company_name' | 'discovered_at'>('score');
  const [page, setPage] = useState(1);
  const pageSize = 8;

  const [showAdd, setShowAdd] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<Prospect | null>(null);
  const [form, setForm] = useState({
    companyName: '',
    website: '',
    country: '',
    location: '',
    industry: '',
    companySize: '',
    contactEmail: '',
    recommendedService: profile.services[0] || 'AI automation',
    description: '',
  });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const filtered = prospects
    .filter((p) => {
      const q = search.toLowerCase();
      return (
        !q ||
        p.companyName.toLowerCase().includes(q) ||
        p.industry.toLowerCase().includes(q) ||
        p.country.toLowerCase().includes(q) ||
        p.recommendedService.toLowerCase().includes(q)
      );
    })
    .sort((a, b) => {
      if (sortBy === 'company_name') return a.companyName.localeCompare(b.companyName);
      if (sortBy === 'discovered_at') return b.discoveredAt.localeCompare(a.discoveredAt);
      return b.score - a.score;
    });

  const totalPages = Math.max(1, Math.ceil(filtered.length / pageSize));
  const paginated = filtered.slice((page - 1) * pageSize, page * pageSize);

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError(null);
    try {
      await auraApi.createProspect(form);
      setShowAdd(false);
      setForm({
        companyName: '',
        website: '',
        country: '',
        location: '',
        industry: '',
        companySize: '',
        contactEmail: '',
        recommendedService: profile.services[0] || 'AI automation',
        description: '',
      });
      await onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save prospect.');
    } finally {
      setSaving(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    await auraApi.deleteProspect(deleteTarget.id);
    setDeleteTarget(null);
    await onRefresh();
  };

  const handleExportCsv = async () => {
    const blob = await auraApi.exportProspectsCsv();
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'aura-prospects.csv';
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleClearSamples = async () => {
    await auraApi.clearSampleProspects();
    await onRefresh();
  };

  const hasSamples = prospects.some((p) => p.isSample);

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div className="min-w-0">
          <h2 className="text-xl sm:text-2xl font-semibold text-black tracking-tight">
            Prospect Database
          </h2>
          <p className="text-sm text-neutral-600 mt-1">
            Companies discovered via Crustdata and Olostep with transparent fit scoring, CSV export, and evidence drawers.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {hasSamples && (
            <button
              type="button"
              onClick={handleClearSamples}
              className="min-h-[40px] px-3.5 py-2 rounded-lg border border-neutral-300 bg-white text-xs font-medium text-black hover:border-orange-600 hover:bg-orange-50 cursor-pointer whitespace-nowrap"
            >
              Remove Sample Data
            </button>
          )}
          <button
            type="button"
            onClick={handleExportCsv}
            className="min-h-[40px] px-3.5 py-2 rounded-lg border border-neutral-300 bg-white text-xs font-medium text-black hover:border-orange-600 hover:bg-orange-50 inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
          >
            <Download className="w-3.5 h-3.5 text-orange-600" />
            <span>Export CSV</span>
          </button>
          <button
            type="button"
            onClick={() => setShowAdd(true)}
            className="min-h-[40px] px-4 py-2 rounded-lg bg-orange-600 hover:bg-orange-700 text-white text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Add Prospect</span>
          </button>
        </div>
      </div>

      {/* Filters */}
      <div className="flex flex-col md:flex-row items-stretch md:items-center gap-3">
        <div className="relative flex-1">
          <Search className="w-4 h-4 text-neutral-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <label htmlFor="prospect-search" className="sr-only">
            Search prospects
          </label>
          <input
            id="prospect-search"
            type="text"
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              setPage(1);
            }}
            placeholder="Search by company, industry, country, or service..."
            className="w-full h-10 pl-9 pr-4 rounded-lg border border-neutral-300 bg-white text-black text-sm focus:outline-none focus:ring-2 focus:ring-orange-600"
          />
        </div>
        <select
          aria-label="Sort prospects"
          value={sortBy}
          onChange={(e) => setSortBy(e.target.value as 'score' | 'company_name' | 'discovered_at')}
          className="h-10 px-3 rounded-lg border border-neutral-300 bg-white text-black text-sm focus:outline-none focus:ring-2 focus:ring-orange-600"
        >
          <option value="score">Sort by Fit Score</option>
          <option value="discovered_at">Sort by Date Discovered</option>
          <option value="company_name">Sort by Company Name</option>
        </select>
      </div>

      {/* Table */}
      <div className="rounded-xl border border-neutral-200 bg-white overflow-hidden">
        {paginated.length === 0 ? (
          <div className="p-10 text-center">
            <p className="text-sm font-medium text-black mb-1">
              No prospects match your current search
            </p>
            <p className="text-xs text-neutral-600 mb-4">
              Add a prospect manually, run Crustdata discovery, or reset your search.
            </p>
            <button
              type="button"
              onClick={() => setShowAdd(true)}
              className="px-4 py-2 rounded-lg bg-orange-600 hover:bg-orange-700 text-white text-xs font-medium cursor-pointer"
            >
              Add First Prospect
            </button>
          </div>
        ) : (
          <>
            {/* Mobile Cards */}
            <div className="md:hidden divide-y divide-neutral-200">
              {paginated.map((p) => (
                <div key={p.id} className="p-4 space-y-2.5">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0 flex-1">
                      <button
                        type="button"
                        onClick={() => onSelectProspect(p)}
                        className="text-sm font-semibold text-black hover:text-orange-600 cursor-pointer text-left break-words"
                      >
                        {p.companyName}
                      </button>
                      <p className="text-xs text-neutral-600 truncate mt-0.5">
                        {p.industry || 'Industry unset'}
                        {p.location || p.country ? ` · ${p.location || p.country}` : ''}
                        {p.isSample ? ' · Sample' : ''}
                      </p>
                    </div>
                    <span className="px-2.5 py-1 rounded-md bg-orange-50 border border-orange-200 font-mono tabular-nums text-xs font-semibold text-orange-700 shrink-0">
                      {p.score}
                    </span>
                  </div>
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                    <span className="text-neutral-700 truncate">
                      {p.recommendedService || '—'}
                    </span>
                    <span className="font-medium text-orange-600 shrink-0">
                      {OUTREACH_STATUS_LABELS[p.outreachStatus] || 'Not Contacted'}
                    </span>
                  </div>
                  <div className="flex items-center gap-2 pt-1">
                    <button
                      type="button"
                      onClick={() => onSelectProspect(p)}
                      aria-label={`View details for ${p.companyName}`}
                      className="flex-1 min-h-[40px] px-3 py-2 rounded-lg border border-neutral-300 bg-white text-black hover:border-orange-600 hover:bg-orange-50 text-xs font-medium inline-flex items-center justify-center gap-1.5 cursor-pointer"
                    >
                      <Eye className="w-3.5 h-3.5 text-orange-600 shrink-0" />
                      <span>Details</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => onOpenOutreach(p)}
                      aria-label={`Outreach to ${p.companyName}`}
                      className="flex-1 min-h-[40px] px-3 py-2 rounded-lg bg-orange-600 hover:bg-orange-700 text-white text-xs font-medium inline-flex items-center justify-center gap-1.5 cursor-pointer"
                    >
                      <MailPlus className="w-3.5 h-3.5 shrink-0" />
                      <span>Outreach</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setDeleteTarget(p)}
                      aria-label={`Delete ${p.companyName}`}
                      className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-lg border border-neutral-200 text-neutral-600 hover:text-orange-700 hover:bg-orange-50 cursor-pointer shrink-0"
                    >
                      <Trash2 className="w-4 h-4" />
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
                  <th className="py-3 px-4 font-medium">Location</th>
                  <th className="py-3 px-4 font-medium">Recommended Service</th>
                  <th className="py-3 px-4 font-medium">Outreach Status</th>
                  <th className="py-3 px-4 font-medium text-right">Score</th>
                  <th className="py-3 px-6 font-medium text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-neutral-200 text-sm">
                {paginated.map((p) => (
                  <tr key={p.id} className="hover:bg-orange-50/40">
                    <td className="py-3.5 px-6">
                      <button
                        type="button"
                        onClick={() => onSelectProspect(p)}
                        className="font-medium text-black hover:text-orange-600 cursor-pointer text-left"
                      >
                        {p.companyName}
                      </button>
                      <p className="text-xs text-neutral-600">
                        {p.industry || 'Industry unset'}
                        {p.isSample ? ' · Sample' : ''}
                      </p>
                    </td>
                    <td className="py-3.5 px-4 text-xs text-neutral-700">
                      {p.location || p.country || '—'}
                    </td>
                    <td className="py-3.5 px-4 text-xs text-black">
                      {p.recommendedService || '—'}
                    </td>
                    <td className="py-3.5 px-4 text-xs font-medium text-orange-600">
                      {OUTREACH_STATUS_LABELS[p.outreachStatus] || 'Not Contacted'}
                    </td>
                    <td className="py-3.5 px-4 text-right font-mono tabular-nums font-semibold text-black">
                      {p.score}
                    </td>
                    <td className="py-3.5 px-6 text-right">
                      <div className="inline-flex items-center justify-end gap-1.5">
                        <button
                          type="button"
                          onClick={() => onSelectProspect(p)}
                          aria-label={`View details for ${p.companyName}`}
                          className="px-2.5 py-1.5 rounded-lg border border-neutral-300 bg-white text-black hover:border-orange-600 hover:bg-orange-50 text-xs font-medium inline-flex items-center gap-1 cursor-pointer"
                        >
                          <Eye className="w-3.5 h-3.5 text-orange-600" />
                          <span>Details</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => onOpenOutreach(p)}
                          aria-label={`Outreach to ${p.companyName}`}
                          className="px-2.5 py-1.5 rounded-lg bg-orange-600 hover:bg-orange-700 text-white text-xs font-medium inline-flex items-center gap-1 cursor-pointer"
                        >
                          <MailPlus className="w-3.5 h-3.5" />
                          <span>Outreach</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => setDeleteTarget(p)}
                          aria-label={`Delete ${p.companyName}`}
                          className="p-1.5 rounded-lg text-neutral-500 hover:text-orange-700 hover:bg-orange-50 cursor-pointer"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            </div>
          </>
        )}

        {totalPages > 1 && (
          <div className="px-4 sm:px-6 py-3 border-t border-neutral-200 flex items-center justify-between text-xs text-neutral-600">
            <span className="font-mono tabular-nums">
              Page {page} of {totalPages}
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={page <= 1}
                onClick={() => setPage((p) => p - 1)}
                className="min-h-[36px] px-3 py-1 rounded border border-neutral-300 bg-white text-black disabled:opacity-40 cursor-pointer"
              >
                Previous
              </button>
              <button
                type="button"
                disabled={page >= totalPages}
                onClick={() => setPage((p) => p + 1)}
                className="min-h-[36px] px-3 py-1 rounded border border-neutral-300 bg-white text-black disabled:opacity-40 cursor-pointer"
              >
                Next
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Add Prospect Modal */}
      {showAdd && (
        <div
          className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-3 sm:p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Add Prospect"
        >
          <form
            onSubmit={handleAdd}
            className="w-full max-w-lg max-h-[92dvh] flex flex-col rounded-xl border border-neutral-200 bg-white overflow-hidden"
          >
            <div className="px-4 sm:px-6 py-3.5 sm:py-4 border-b border-neutral-200 flex items-center justify-between shrink-0">
              <h3 className="text-base font-semibold text-black">
                Add Prospect
              </h3>
              <button
                type="button"
                onClick={() => setShowAdd(false)}
                aria-label="Close modal"
                className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-lg text-neutral-600 hover:text-black hover:bg-neutral-100"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-4 sm:p-6 space-y-3 overflow-y-auto flex-1">
              {error && <p className="text-xs font-medium text-orange-700">{error}</p>}
              <div>
                <label htmlFor="add-company" className="block text-xs text-neutral-700 mb-1">
                  Company Name *
                </label>
                <input
                  id="add-company"
                  required
                  value={form.companyName}
                  onChange={(e) => setForm({ ...form, companyName: e.target.value })}
                  className="w-full h-9 px-3 rounded-lg border border-neutral-300 bg-white text-black text-sm focus:outline-none focus:ring-2 focus:ring-orange-600"
                />
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label htmlFor="add-website" className="block text-xs text-neutral-700 mb-1">
                    Website URL
                  </label>
                  <input
                    id="add-website"
                    value={form.website}
                    onChange={(e) => setForm({ ...form, website: e.target.value })}
                    placeholder="https://company.com"
                    className="w-full h-9 px-3 rounded-lg border border-neutral-300 bg-white text-black text-sm focus:outline-none focus:ring-2 focus:ring-orange-600"
                  />
                </div>
                <div>
                  <label htmlFor="add-email" className="block text-xs text-neutral-700 mb-1">
                    Contact Email
                  </label>
                  <input
                    id="add-email"
                    type="email"
                    value={form.contactEmail}
                    onChange={(e) => setForm({ ...form, contactEmail: e.target.value })}
                    className="w-full h-9 px-3 rounded-lg border border-neutral-300 bg-white text-black text-sm focus:outline-none focus:ring-2 focus:ring-orange-600"
                  />
                </div>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label htmlFor="add-country" className="block text-xs text-neutral-700 mb-1">
                    Country
                  </label>
                  <input
                    id="add-country"
                    value={form.country}
                    onChange={(e) => setForm({ ...form, country: e.target.value })}
                    className="w-full h-9 px-3 rounded-lg border border-neutral-300 bg-white text-black text-sm focus:outline-none focus:ring-2 focus:ring-orange-600"
                  />
                </div>
                <div>
                  <label htmlFor="add-industry" className="block text-xs text-neutral-700 mb-1">
                    Industry
                  </label>
                  <input
                    id="add-industry"
                    value={form.industry}
                    onChange={(e) => setForm({ ...form, industry: e.target.value })}
                    className="w-full h-9 px-3 rounded-lg border border-neutral-300 bg-white text-black text-sm focus:outline-none focus:ring-2 focus:ring-orange-600"
                  />
                </div>
              </div>
              <div>
                <label htmlFor="add-service" className="block text-xs text-neutral-700 mb-1">
                  Recommended Service
                </label>
                <select
                  id="add-service"
                  value={form.recommendedService}
                  onChange={(e) => setForm({ ...form, recommendedService: e.target.value })}
                  className="w-full h-9 px-3 rounded-lg border border-neutral-300 bg-white text-black text-sm focus:outline-none focus:ring-2 focus:ring-orange-600"
                >
                  {profile.services.map((s) => (
                    <option key={s} value={s}>
                      {s}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label htmlFor="add-desc" className="block text-xs text-neutral-700 mb-1">
                  Description &amp; Notes
                </label>
                <textarea
                  id="add-desc"
                  rows={3}
                  value={form.description}
                  onChange={(e) => setForm({ ...form, description: e.target.value })}
                  className="w-full px-3 py-2 rounded-lg border border-neutral-300 bg-white text-black text-sm focus:outline-none focus:ring-2 focus:ring-orange-600"
                />
              </div>
            </div>
            <div className="px-4 sm:px-6 py-3.5 sm:py-4 border-t border-neutral-200 flex justify-end gap-2.5 bg-neutral-50 shrink-0">
              <button
                type="button"
                onClick={() => setShowAdd(false)}
                className="min-h-[40px] px-4 py-2 rounded-lg border border-neutral-300 bg-white text-black text-xs font-medium cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={saving}
                className="min-h-[40px] px-4 py-2 rounded-lg bg-orange-600 hover:bg-orange-700 text-white text-xs font-medium cursor-pointer"
              >
                {saving ? 'Saving...' : 'Save Prospect'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Delete Confirmation Modal */}
      {deleteTarget && (
        <div
          className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Confirm delete prospect"
        >
          <div className="w-full max-w-md rounded-xl border border-neutral-200 bg-white p-6 space-y-4">
            <h3 className="text-base font-semibold text-black">
              Delete {deleteTarget.companyName}?
            </h3>
            <p className="text-xs text-neutral-600">
              This permanently removes the prospect record, score breakdown, and notes from your database.
            </p>
            <div className="flex justify-end gap-3">
              <button
                type="button"
                onClick={() => setDeleteTarget(null)}
                className="px-4 py-2 rounded-lg border border-neutral-300 bg-white text-black text-xs font-medium cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleConfirmDelete}
                className="px-4 py-2 rounded-lg bg-orange-600 hover:bg-orange-700 text-white text-xs font-medium cursor-pointer"
              >
                Delete Prospect
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
