import React, { useState } from 'react';
import { ExternalLink, Mail, MailPlus, Save, X } from 'lucide-react';
import {
  OUTREACH_STATUS_LABELS,
  OutreachDraft,
  OutreachStatus,
  Prospect,
  ProspectCommunication,
} from '../shared/types';

interface ProspectDetailDrawerProps {
  prospect: Prospect | null;
  communications: ProspectCommunication[];
  drafts: OutreachDraft[];
  onClose: () => void;
  onSaveNotes: (prospectId: string, notes: string) => Promise<void>;
  onUpdateStatus: (prospectId: string, status: OutreachStatus) => Promise<void>;
  onOpenOutreach: (prospect: Prospect) => void;
}

export const ProspectDetailDrawer: React.FC<ProspectDetailDrawerProps> = ({
  prospect,
  communications,
  drafts,
  onClose,
  onSaveNotes,
  onUpdateStatus,
  onOpenOutreach,
}) => {
  const [notes, setNotes] = useState(prospect?.notes ?? '');
  const [savingNotes, setSavingNotes] = useState(false);
  const [updatingStatus, setUpdatingStatus] = useState(false);

  React.useEffect(() => {
    setNotes(prospect?.notes ?? '');
  }, [prospect]);

  if (!prospect) return null;

  const companyComms = communications.filter((c) => c.prospectId === prospect.id);
  const companyDrafts = drafts.filter((d) => d.prospectId === prospect.id);

  const handleSave = async () => {
    setSavingNotes(true);
    try {
      await onSaveNotes(prospect.id, notes);
    } finally {
      setSavingNotes(false);
    }
  };

  const handleStatusChange = async (nextStatus: OutreachStatus) => {
    setUpdatingStatus(true);
    try {
      await onUpdateStatus(prospect.id, nextStatus);
    } finally {
      setUpdatingStatus(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-black/50 flex justify-end"
      role="dialog"
      aria-modal="true"
      aria-label={`Prospect report for ${prospect.companyName}`}
    >
      <div className="w-full max-w-2xl bg-white border-l border-neutral-200 h-full overflow-y-auto flex flex-col">
        <div className="px-4 sm:px-6 py-4 sm:py-5 border-b border-neutral-200 flex items-start justify-between gap-3 sticky top-0 bg-white z-10">
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-neutral-600 mb-1">
              <span className="truncate">{prospect.industry || 'Uncategorized Industry'}</span>
              <span aria-hidden="true">·</span>
              <span className="truncate">{prospect.location || prospect.country || 'Location unknown'}</span>
              {prospect.isSample && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="text-orange-600 font-medium">Sample Data</span>
                </>
              )}
            </div>
            <h2 className="text-lg sm:text-xl font-semibold text-black truncate">
              {prospect.companyName}
            </h2>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => onOpenOutreach(prospect)}
              className="px-3.5 py-2 min-h-[40px] rounded-lg bg-orange-600 hover:bg-orange-700 text-white text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer"
            >
              <MailPlus className="w-3.5 h-3.5" />
              <span>Outreach</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close prospect report"
              className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-lg border border-neutral-200 text-neutral-600 hover:text-black hover:bg-orange-50 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        <div className="p-4 sm:p-6 space-y-6 flex-1">
          {/* Outreach Status & Verified Contact */}
          <div className="p-4 rounded-xl border border-neutral-200 bg-white grid grid-cols-1 sm:grid-cols-2 gap-4 items-center">
            <div>
              <label
                htmlFor="drawer-outreach-status"
                className="block text-xs font-medium text-neutral-700 mb-1"
              >
                Outreach Pipeline Status
              </label>
              <select
                id="drawer-outreach-status"
                value={prospect.outreachStatus}
                disabled={updatingStatus}
                onChange={(e) => handleStatusChange(e.target.value as OutreachStatus)}
                className="w-full h-9 px-3 rounded-lg border border-neutral-300 bg-white text-black text-xs font-medium focus:outline-none focus:ring-2 focus:ring-orange-600"
              >
                {(Object.keys(OUTREACH_STATUS_LABELS) as OutreachStatus[]).map((statusKey) => (
                  <option key={statusKey} value={statusKey}>
                    {OUTREACH_STATUS_LABELS[statusKey]}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <p className="text-xs font-medium text-neutral-700 mb-1">
                Verified Contact Email
              </p>
              <p className="text-xs font-mono text-black truncate">
                {prospect.contactEmail ||
                  prospect.contacts.find((c) => c.email && c.emailVerified !== false)?.email ||
                  'No verified email recorded (manual entry required)'}
              </p>
            </div>
          </div>

          {/* Score Overview */}
          <div className="p-5 rounded-xl border border-neutral-200 bg-neutral-50">
            <div className="flex items-baseline justify-between gap-4 mb-3">
              <div>
                <p className="text-xs text-neutral-600">Prospect-Fit Score</p>
                <p className="text-3xl font-mono tabular-nums font-semibold text-black">
                  {prospect.score}
                  <span className="text-sm text-neutral-500 font-normal"> / 100</span>
                </p>
              </div>
              <div className="text-right">
                <p className="text-xs text-neutral-600">Research Confidence</p>
                <p className="text-sm font-semibold text-orange-600">
                  {prospect.confidenceLevel}
                </p>
              </div>
            </div>

            <div className="space-y-2.5 mt-4">
              {prospect.scoreBreakdown.breakdown.map((factor) => {
                const pct = factor.maxScore > 0 ? Math.min(100, Math.round((factor.score / factor.maxScore) * 100)) : 0;
                return (
                  <div key={factor.factor}>
                    <div className="flex items-center justify-between text-xs mb-1">
                      <span className="font-medium text-black">
                        {factor.label}
                      </span>
                      <span className="font-mono tabular-nums text-neutral-700">
                        {factor.score} / {factor.maxScore}
                      </span>
                    </div>
                    <div className="h-1.5 rounded-full bg-neutral-200 overflow-hidden">
                      <div
                        className="h-full bg-orange-600 rounded-full"
                        style={{ width: `${pct}%` }}
                      />
                    </div>
                    <p className="text-xs text-neutral-600 mt-1">{factor.reason}</p>
                  </div>
                );
              })}
            </div>
            <p className="text-xs text-neutral-500 mt-4 pt-3 border-t border-neutral-200">
              {prospect.scoreBreakdown.disclaimer}
            </p>
          </div>

          {/* Evidence Separation */}
          <div className="space-y-4">
            <h3 className="text-sm font-semibold text-black">
              Structured Research Report
            </h3>
            <p className="text-sm text-neutral-700 leading-relaxed">
              {prospect.research.summary || prospect.description}
            </p>

            <div className="grid grid-cols-1 gap-3">
              <div className="p-4 rounded-lg border border-neutral-200 bg-white">
                <p className="text-xs font-semibold text-orange-600 mb-2">
                  Verified Facts
                </p>
                {prospect.research.verifiedFacts.length > 0 ? (
                  <ul className="list-disc pl-4 space-y-1 text-xs text-neutral-800">
                    {prospect.research.verifiedFacts.map((f, i) => (
                      <li key={i}>{f}</li>
                    ))}
                  </ul>
                ) : (
                  <p className="text-xs text-neutral-500">No verified facts recorded yet.</p>
                )}
              </div>

              <div className="p-4 rounded-lg border border-neutral-200 bg-white">
                <p className="text-xs font-semibold text-black mb-2">
                  Observed Signals
                </p>
                {prospect.research.observedSignals.length > 0 || prospect.opportunitySignals.length > 0 ? (
                  <ul className="list-disc pl-4 space-y-1 text-xs text-neutral-800">
                    {Array.from(new Set([...prospect.research.observedSignals, ...prospect.opportunitySignals])).map((s, i) => (
                      <li key={i}>{s}</li>
                    ))}
                  </ul>
                ) : (
                  <p className="text-xs text-neutral-500">No observed signals captured yet.</p>
                )}
              </div>

              <div className="p-4 rounded-lg border border-orange-200 bg-orange-50/40">
                <p className="text-xs font-semibold text-orange-700 mb-2">
                  AI-Generated Hypotheses
                </p>
                {prospect.research.aiHypotheses.length > 0 ? (
                  <ul className="list-disc pl-4 space-y-1 text-xs text-neutral-800">
                    {prospect.research.aiHypotheses.map((h, i) => (
                      <li key={i}>{h}</li>
                    ))}
                  </ul>
                ) : (
                  <p className="text-xs text-neutral-500">No hypotheses generated yet.</p>
                )}
              </div>
            </div>
          </div>

          {/* Company Communication Timeline */}
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold text-black">
                Communication Timeline ({companyComms.length + companyDrafts.length})
              </h3>
              <button
                type="button"
                onClick={() => onOpenOutreach(prospect)}
                className="text-xs font-medium text-orange-600 hover:underline cursor-pointer"
              >
                Compose new email
              </button>
            </div>

            {companyComms.length === 0 && companyDrafts.length === 0 ? (
              <div className="p-4 rounded-lg border border-neutral-200 bg-neutral-50 text-xs text-neutral-600">
                No outreach emails or replies recorded for {prospect.companyName} yet.
              </div>
            ) : (
              <div className="space-y-2.5">
                {companyComms.map((item) => (
                  <div
                    key={item.id}
                    className="p-3.5 rounded-lg border border-neutral-200 bg-white space-y-1"
                  >
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <span className="font-semibold text-orange-600 inline-flex items-center gap-1">
                        <Mail className="w-3 h-3" />
                        {item.direction === 'INBOUND' ? 'Reply Received' : 'Email Sent'}
                      </span>
                      <span className="font-mono text-neutral-500">
                        {new Date(item.occurredAt).toLocaleString()}
                      </span>
                    </div>
                    <p className="text-xs font-semibold text-black">{item.subject}</p>
                    <p className="text-xs text-neutral-600">
                      From {item.fromEmail || 'Workspace'} to {item.toEmail || 'Recipient'}
                    </p>
                    {item.snippet && (
                      <p className="text-xs text-neutral-700 line-clamp-2">{item.snippet}</p>
                    )}
                  </div>
                ))}
                {companyDrafts
                  .filter((d) => d.status !== 'SENT')
                  .map((d) => (
                    <div
                      key={d.id}
                      className="p-3.5 rounded-lg border border-orange-200 bg-orange-50/30 space-y-1"
                    >
                      <div className="flex items-center justify-between gap-2 text-xs">
                        <span className="font-semibold text-black">
                          {d.status === 'FAILED' ? 'Failed Send' : 'Saved Draft'}
                        </span>
                        <span className="font-mono text-neutral-500">
                          {new Date(d.updatedAt).toLocaleString()}
                        </span>
                      </div>
                      <p className="text-xs font-semibold text-black">{d.subject || 'Untitled Draft'}</p>
                      {d.errorMessage && (
                        <p className="text-xs text-orange-700">{d.errorMessage}</p>
                      )}
                    </div>
                  ))}
              </div>
            )}
          </div>

          {/* Missing Info & Sources */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="p-4 rounded-lg border border-neutral-200 bg-white">
              <p className="text-xs font-semibold text-black mb-2">
                Missing Information
              </p>
              {prospect.scoreBreakdown.missingInformation.length > 0 ? (
                <ul className="list-disc pl-4 space-y-1 text-xs text-neutral-700">
                  {prospect.scoreBreakdown.missingInformation.map((m, i) => (
                    <li key={i}>{m}</li>
                  ))}
                </ul>
              ) : (
                <p className="text-xs text-orange-600 font-medium">All core profile fields populated.</p>
              )}
            </div>

            <div className="p-4 rounded-lg border border-neutral-200 bg-white min-w-0">
              <p className="text-xs font-semibold text-black mb-2">
                Cited Sources
              </p>
              {prospect.sourceUrls.length > 0 ? (
                <ul className="space-y-1.5 text-xs">
                  {prospect.sourceUrls.map((url, i) => (
                    <li key={i} className="min-w-0">
                      <a
                        href={url.startsWith('http') ? url : `https://${url}`}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="text-orange-600 hover:underline inline-flex items-start gap-1 max-w-full break-all"
                      >
                        <ExternalLink className="w-3 h-3 shrink-0 mt-0.5" />
                        <span className="break-all">{url}</span>
                      </a>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-xs text-neutral-500">No source URLs recorded.</p>
              )}
            </div>
          </div>

          {/* Notes */}
          <div>
            <label htmlFor="prospect-notes" className="block text-xs font-semibold text-black mb-2">
              Internal Notes
            </label>
            <textarea
              id="prospect-notes"
              rows={3}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              className="w-full px-3 py-2 rounded-lg border border-neutral-300 bg-white text-sm text-black focus:outline-none focus:ring-2 focus:ring-orange-600"
              placeholder="Add research notes, blockers, or custom context..."
            />
            <div className="mt-2 flex justify-end">
              <button
                type="button"
                onClick={handleSave}
                disabled={savingNotes}
                className="px-4 py-2 min-h-[40px] rounded-lg bg-orange-600 hover:bg-orange-700 disabled:opacity-50 text-xs font-medium text-white inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Save className="w-3.5 h-3.5" />
                <span>{savingNotes ? 'Saving...' : 'Save Notes'}</span>
              </button>
            </div>
          </div>
        </div>

        <div className="px-4 sm:px-6 py-3.5 sm:py-4 pb-safe border-t border-neutral-200 bg-neutral-50 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 sticky bottom-0">
          <div className="text-xs text-neutral-600 truncate">
            Recommended Service:{' '}
            <span className="text-black font-medium">{prospect.recommendedService || 'General'}</span>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => onOpenOutreach(prospect)}
              className="flex-1 sm:flex-initial px-4 py-2 min-h-[40px] rounded-lg bg-orange-600 hover:bg-orange-700 text-white text-xs font-medium cursor-pointer whitespace-nowrap"
            >
              Open Outreach
            </button>
            <button
              type="button"
              onClick={onClose}
              className="flex-1 sm:flex-initial px-4 py-2 min-h-[40px] rounded-lg border border-neutral-300 bg-white hover:bg-orange-50 text-black text-xs font-medium cursor-pointer whitespace-nowrap"
            >
              Close Report
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
