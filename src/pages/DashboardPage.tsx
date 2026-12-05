import React from 'react';
import { ArrowRight, CheckCircle2, Clock, PlugZap } from 'lucide-react';
import {
  ActivityLogEntry,
  DashboardStats,
  IntegrationStatusView,
} from '../shared/types';
import { NavSection } from '../components/Layout';

interface DashboardPageProps {
  stats: DashboardStats;
  activity: ActivityLogEntry[];
  integrations: IntegrationStatusView[];
  onNavigate: (nav: NavSection) => void;
}

const ACTIVE_PROVIDERS = new Set(['gemini', 'crustdata', 'olostep', 'gmail']);

export const DashboardPage: React.FC<DashboardPageProps> = ({
  stats,
  activity,
  integrations,
  onNavigate,
}) => {
  const connectedEngines = integrations.filter((int) => ACTIVE_PROVIDERS.has(int.provider));
  const crustdataCredits =
    connectedEngines.find((e) => e.provider === 'crustdata')?.creditsUsed ?? 0;

  const kpis = [
    { label: 'Saved Prospects', value: stats.totalProspects, action: () => onNavigate('prospects') },
    { label: 'High-Fit (75+)', value: stats.highFitProspects, action: () => onNavigate('opportunities') },
    { label: 'Emails Sent', value: stats.emailsSent, action: () => onNavigate('outreach') },
    { label: 'Crustdata Credits', value: crustdataCredits, action: () => onNavigate('opportunities') },
  ];

  return (
    <div className="space-y-6 sm:space-y-8">
      {/* Header Summary */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div className="min-w-0">
          <h2 className="text-xl sm:text-2xl font-semibold text-black tracking-tight">
            Workspace Overview
          </h2>
          <p className="text-sm text-neutral-600 mt-1">
            Live status across Google Gemini orchestration, Crustdata discovery, Olostep research, and Gmail outreach.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => onNavigate('opportunities')}
            className="min-h-[40px] px-3.5 sm:px-4 py-2 rounded-lg border border-neutral-300 bg-white text-xs font-medium text-black hover:border-orange-600 hover:bg-orange-50 transition-colors cursor-pointer whitespace-nowrap"
          >
            Discover Prospects
          </button>
          <button
            type="button"
            onClick={() => onNavigate('outreach')}
            className="min-h-[40px] px-3.5 sm:px-4 py-2 rounded-lg border border-neutral-300 bg-white text-xs font-medium text-black hover:border-orange-600 hover:bg-orange-50 transition-colors cursor-pointer whitespace-nowrap"
          >
            Outreach Workspace
          </button>
          <button
            type="button"
            onClick={() => onNavigate('chat')}
            className="min-h-[40px] px-3.5 sm:px-4 py-2 rounded-lg bg-orange-600 hover:bg-orange-700 text-white text-xs font-medium transition-colors cursor-pointer whitespace-nowrap inline-flex items-center gap-1.5"
          >
            <span>Open AI Chat</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
        {kpis.map((kpi) => (
          <button
            key={kpi.label}
            type="button"
            onClick={kpi.action}
            className="text-left p-4 sm:p-5 rounded-xl border border-neutral-200 bg-white hover:border-orange-400 transition-colors cursor-pointer min-w-0"
          >
            <p className="text-xs font-medium text-neutral-600 truncate">{kpi.label}</p>
            <p className="text-2xl font-mono tabular-nums font-semibold text-black mt-2">
              {kpi.value}
            </p>
          </button>
        ))}
      </div>

      {/* Main Split: Recent Activity + Connected Engines */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 sm:gap-6">
        <section className="lg:col-span-7 rounded-xl border border-neutral-200 bg-white p-4 sm:p-6 min-w-0">
          <div className="flex items-center justify-between mb-4">
            <h3 className="text-base font-semibold text-black">
              Recent Activity
            </h3>
            <button
              type="button"
              onClick={() => onNavigate('prospects')}
              className="text-xs font-medium text-orange-600 hover:underline cursor-pointer"
            >
              View prospects
            </button>
          </div>
          {activity.length === 0 ? (
            <p className="text-sm text-neutral-500 py-6">No workspace activity logged yet.</p>
          ) : (
            <div className="divide-y divide-neutral-200">
              {activity.slice(0, 8).map((item) => (
                <div key={item.id} className="py-3 flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-sm text-black break-words">{item.summary}</p>
                    <p className="text-xs text-neutral-600 mt-0.5 break-words">
                      {item.category} · {item.action}
                    </p>
                  </div>
                  <span className="text-xs font-mono tabular-nums text-neutral-500 shrink-0">
                    {new Date(item.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                  </span>
                </div>
              ))}
            </div>
          )}
        </section>

        <section className="lg:col-span-5 rounded-xl border border-neutral-200 bg-white p-4 sm:p-6 min-w-0">
          <div className="flex items-center justify-between mb-4">
            <h3 className="text-base font-semibold text-black">
              Connected Engines
            </h3>
            <button
              type="button"
              onClick={() => onNavigate('integrations')}
              className="text-xs font-medium text-orange-600 hover:underline cursor-pointer"
            >
              Manage keys
            </button>
          </div>
          <div className="divide-y divide-neutral-200">
            {connectedEngines.map((int) => (
              <div key={int.provider} className="py-3 flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-sm font-medium text-black truncate">
                    {int.name}
                  </p>
                  <p className="text-xs text-neutral-600 truncate">
                    {int.category}
                  </p>
                </div>
                <div className="flex items-center gap-1.5 text-xs font-medium shrink-0">
                  {int.status === 'CONNECTED' || int.status === 'READY' ? (
                    <>
                      <CheckCircle2 className="w-3.5 h-3.5 text-orange-600" />
                      <span className="text-orange-600">
                        {int.status === 'CONNECTED' ? 'Connected' : 'Ready'}
                      </span>
                    </>
                  ) : int.status === 'ERROR' ? (
                    <>
                      <PlugZap className="w-3.5 h-3.5 text-orange-700" />
                      <span className="text-orange-700">Error</span>
                    </>
                  ) : (
                    <>
                      <Clock className="w-3.5 h-3.5 text-neutral-400" />
                      <span className="text-neutral-600">Not Configured</span>
                    </>
                  )}
                </div>
              </div>
            ))}
          </div>
        </section>
      </div>
    </div>
  );
};
