import React, { useState } from 'react';
import {
  CheckCircle2,
  Clock,
  KeyRound,
  Mail,
  Play,
  PlugZap,
  RefreshCw,
  Trash2,
  Unplug,
} from 'lucide-react';
import { IntegrationProvider, IntegrationStatusView } from '../shared/types';
import { auraApi } from '../services/api';

interface IntegrationsPageProps {
  integrations: IntegrationStatusView[];
  gmailConnected: boolean;
  gmailEmail: string | null;
  onConnectGmail: () => Promise<void>;
  onDisconnectGmail: () => void;
  onRefresh: () => Promise<void>;
}

const ACTIVE_PROVIDERS = new Set<IntegrationProvider>(['gemini', 'crustdata', 'olostep', 'gmail']);

export const IntegrationsPage: React.FC<IntegrationsPageProps> = ({
  integrations,
  gmailConnected,
  gmailEmail,
  onConnectGmail,
  onDisconnectGmail,
  onRefresh,
}) => {
  const [formValues, setFormValues] = useState<Record<string, Record<string, string>>>({});
  const [busyProvider, setBusyProvider] = useState<string | null>(null);
  const [messages, setMessages] = useState<Record<string, { ok: boolean; text: string }>>({});

  const activeIntegrations = integrations.filter((item) => ACTIVE_PROVIDERS.has(item.provider));

  const updateField = (provider: string, key: string, val: string) => {
    setFormValues((prev) => ({
      ...prev,
      [provider]: { ...(prev[provider] || {}), [key]: val },
    }));
  };

  const handleSave = async (provider: IntegrationProvider) => {
    const cfg = formValues[provider] || {};
    if (Object.values(cfg).every((v) => !v.trim())) return;
    setBusyProvider(provider);
    try {
      await auraApi.saveIntegration(provider, cfg);
      setFormValues((prev) => ({ ...prev, [provider]: {} }));
      setMessages((prev) => ({
        ...prev,
        [provider]: { ok: true, text: 'Credentials encrypted and stored on server.' },
      }));
      await onRefresh();
    } catch (err) {
      setMessages((prev) => ({
        ...prev,
        [provider]: { ok: false, text: err instanceof Error ? err.message : 'Save failed.' },
      }));
    } finally {
      setBusyProvider(null);
    }
  };

  const handleTest = async (provider: IntegrationProvider) => {
    setBusyProvider(provider);
    try {
      if (provider === 'gmail') {
        const res = await auraApi.getGmailStatus();
        setMessages((prev) => ({
          ...prev,
          gmail: {
            ok: res.connected,
            text: res.connected
              ? `Connected to ${res.gmailEmail || gmailEmail || 'Gmail account'}`
              : 'Gmail not connected. Click Connect Gmail to authorize.',
          },
        }));
      } else {
        const res = await auraApi.testIntegration(provider);
        setMessages((prev) => ({
          ...prev,
          [provider]: { ok: res.ok, text: res.message },
        }));
      }
      await onRefresh();
    } catch (err) {
      setMessages((prev) => ({
        ...prev,
        [provider]: { ok: false, text: err instanceof Error ? err.message : 'Connection test failed.' },
      }));
    } finally {
      setBusyProvider(null);
    }
  };

  const handleGmailConnect = async () => {
    setBusyProvider('gmail');
    try {
      await onConnectGmail();
      setMessages((prev) => ({
        ...prev,
        gmail: { ok: true, text: 'Gmail OAuth authorized in memory.' },
      }));
      await onRefresh();
    } catch (err) {
      setMessages((prev) => ({
        ...prev,
        gmail: { ok: false, text: err instanceof Error ? err.message : 'Gmail authorization failed.' },
      }));
    } finally {
      setBusyProvider(null);
    }
  };

  const handleGmailDisconnect = () => {
    onDisconnectGmail();
    setMessages((prev) => ({
      ...prev,
      gmail: { ok: true, text: 'Gmail account disconnected from session.' },
    }));
  };

  const handleClear = async (provider: IntegrationProvider) => {
    setBusyProvider(provider);
    try {
      await auraApi.clearIntegration(provider);
      setMessages((prev) => ({
        ...prev,
        [provider]: { ok: true, text: 'Removed saved credentials.' },
      }));
      await onRefresh();
    } finally {
      setBusyProvider(null);
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-xl sm:text-2xl font-semibold text-black tracking-tight">
          Connected Integrations
        </h2>
        <p className="text-sm text-neutral-600 mt-1">
          Manage your active AI, data, and email engines: Google Gemini, Crustdata, Olostep, and Gmail.
        </p>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4 sm:gap-5">
        {activeIntegrations.map((item) => {
          const msg = messages[item.provider];
          const isBusy = busyProvider === item.provider;
          const isGmail = item.provider === 'gmail';
          const effectiveStatus = isGmail
            ? gmailConnected
              ? 'CONNECTED'
              : 'NOT_CONFIGURED'
            : item.status;

          return (
            <section
              key={item.provider}
              className="p-4 sm:p-6 rounded-xl border border-neutral-200 bg-white flex flex-col justify-between gap-4 min-w-0"
            >
              <div className="space-y-3">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <p className="text-xs text-neutral-600">{item.category}</p>
                    <h3 className="text-base font-semibold text-black mt-0.5">
                      {item.name}
                    </h3>
                  </div>

                  <div className="flex items-center gap-1.5 text-xs font-medium shrink-0">
                    {effectiveStatus === 'CONNECTED' || effectiveStatus === 'READY' ? (
                      <>
                        <CheckCircle2 className="w-4 h-4 text-orange-600" />
                        <span className="text-orange-600">
                          {effectiveStatus === 'CONNECTED' ? 'Connected' : 'Ready'}
                        </span>
                      </>
                    ) : effectiveStatus === 'ERROR' ? (
                      <>
                        <PlugZap className="w-4 h-4 text-orange-700" />
                        <span className="text-orange-700">Error</span>
                      </>
                    ) : (
                      <>
                        <Clock className="w-4 h-4 text-neutral-400" />
                        <span className="text-neutral-600">Not Connected</span>
                      </>
                    )}
                  </div>
                </div>

                <p className="text-xs text-neutral-700 leading-relaxed">
                  {item.documentationNote}
                </p>

                {isGmail && (
                  <div className="p-3 rounded-lg border border-neutral-200 bg-neutral-50 text-xs break-all">
                    <span className="text-neutral-600">Connected Mailbox: </span>
                    <span className="font-mono font-medium text-black">
                      {gmailConnected ? (gmailEmail || 'Authorized Gmail Account') : 'Not connected'}
                    </span>
                  </div>
                )}

                <div className="flex flex-wrap items-center gap-3 text-xs text-neutral-600">
                  <span>{item.creditNote}</span>
                  {item.creditsUsed > 0 && (
                    <span className="font-mono tabular-nums text-black font-medium">
                      · {item.creditsUsed} credits logged
                    </span>
                  )}
                </div>

                {item.lastError && !isGmail && (
                  <p className="text-xs font-medium text-orange-700 break-words">Last error: {item.lastError}</p>
                )}

                {msg && (
                  <p
                    className={`text-xs font-medium break-words ${
                      msg.ok ? 'text-orange-600' : 'text-black'
                    }`}
                  >
                    {msg.text}
                  </p>
                )}

                {/* User-configurable fields */}
                {item.requiredFields.length > 0 && (
                  <div className="space-y-2.5 pt-2">
                    {item.requiredFields.map((field) => (
                      <div key={field.key}>
                        <label
                          htmlFor={`int-${item.provider}-${field.key}`}
                          className="block text-xs text-neutral-700 mb-1"
                        >
                          {field.label}
                        </label>
                        <input
                          id={`int-${item.provider}-${field.key}`}
                          type={field.secret ? 'password' : 'text'}
                          value={formValues[item.provider]?.[field.key] ?? ''}
                          onChange={(e) => updateField(item.provider, field.key, e.target.value)}
                          placeholder={
                            item.hasUserKey && field.secret
                              ? '•••••••••••••••• (saved securely — enter to replace)'
                              : field.placeholder
                          }
                          className="w-full h-9 px-3 rounded-lg border border-neutral-300 bg-white text-black text-xs focus:outline-none focus:ring-2 focus:ring-orange-600"
                        />
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Action Row */}
              <div className="flex flex-wrap items-center justify-end gap-2 pt-3 border-t border-neutral-200">
                {isGmail ? (
                  <>
                    {gmailConnected && (
                      <button
                        type="button"
                        onClick={handleGmailDisconnect}
                        disabled={isBusy}
                        className="min-h-[40px] px-3.5 py-2 rounded-lg border border-neutral-300 bg-white text-black text-xs font-medium hover:border-orange-600 hover:bg-orange-50 inline-flex items-center gap-1.5 cursor-pointer"
                      >
                        <Unplug className="w-3.5 h-3.5 text-orange-600" />
                        <span>Disconnect</span>
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => handleTest('gmail')}
                      disabled={isBusy}
                      className="min-h-[40px] px-3.5 py-2 rounded-lg border border-neutral-300 bg-white text-black text-xs font-medium hover:border-orange-600 hover:bg-orange-50 inline-flex items-center gap-1.5 cursor-pointer"
                    >
                      <Play className="w-3.5 h-3.5 text-orange-600" />
                      <span>Verify Status</span>
                    </button>
                    <button
                      type="button"
                      onClick={handleGmailConnect}
                      disabled={isBusy}
                      className="min-h-[40px] px-3.5 py-2 rounded-lg bg-orange-600 hover:bg-orange-700 disabled:opacity-50 text-white text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer"
                    >
                      {gmailConnected ? (
                        <RefreshCw className="w-3.5 h-3.5" />
                      ) : (
                        <Mail className="w-3.5 h-3.5" />
                      )}
                      <span>
                        {isBusy ? 'Connecting...' : gmailConnected ? 'Reconnect Gmail' : 'Connect Gmail'}
                      </span>
                    </button>
                  </>
                ) : (
                  <>
                    {item.requiredFields.length > 0 && (
                      <>
                        {item.hasUserKey && (
                          <button
                            type="button"
                            onClick={() => handleClear(item.provider)}
                            disabled={isBusy}
                            className="min-h-[40px] px-3 py-2 rounded-lg border border-neutral-300 bg-white text-xs text-black hover:border-orange-600 hover:bg-orange-50 inline-flex items-center gap-1 cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5 text-orange-600" />
                            <span>Remove Key</span>
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => handleSave(item.provider)}
                          disabled={isBusy}
                          className="min-h-[40px] px-3.5 py-2 rounded-lg border border-neutral-300 bg-white text-black text-xs font-medium hover:border-orange-600 hover:bg-orange-50 inline-flex items-center gap-1.5 cursor-pointer"
                        >
                          <KeyRound className="w-3.5 h-3.5 text-orange-600" />
                          <span>Save Encrypted</span>
                        </button>
                      </>
                    )}

                    <button
                      type="button"
                      onClick={() => handleTest(item.provider)}
                      disabled={isBusy}
                      className="min-h-[40px] px-3.5 py-2 rounded-lg bg-orange-600 hover:bg-orange-700 disabled:opacity-50 text-white text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer"
                    >
                      <Play className="w-3.5 h-3.5" />
                      <span>{isBusy ? 'Testing...' : 'Test Connection'}</span>
                    </button>
                  </>
                )}
              </div>
            </section>
          );
        })}
      </div>
    </div>
  );
};
