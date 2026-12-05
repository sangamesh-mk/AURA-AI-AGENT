import React, { useState } from 'react';
import { Download, Save, Trash2 } from 'lucide-react';
import { UserProfile } from '../shared/types';
import { auraApi } from '../services/api';

interface SettingsPageProps {
  profile: UserProfile;
  onRefresh: () => Promise<void>;
  onAccountDeleted: () => Promise<void>;
}

export const SettingsPage: React.FC<SettingsPageProps> = ({
  profile,
  onRefresh,
  onAccountDeleted,
}) => {
  const [name, setName] = useState(profile.name);
  const [roleTitle, setRoleTitle] = useState(profile.roleTitle);
  const [businessName, setBusinessName] = useState(profile.businessName);
  const [saving, setSaving] = useState(false);
  const [savedMsg, setSavedMsg] = useState<string | null>(null);
  const [confirmDeleteOpen, setConfirmDeleteOpen] = useState(false);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setSavedMsg(null);
    try {
      await auraApi.updateMe({ name, roleTitle, businessName });
      await onRefresh();
      setSavedMsg('Profile settings saved.');
    } finally {
      setSaving(false);
    }
  };

  const handleExport = async () => {
    const blob = await auraApi.exportAccount();
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'aura-account-export.json';
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleDeleteAccount = async () => {
    await auraApi.deleteAccount();
    setConfirmDeleteOpen(false);
    await onAccountDeleted();
  };

  return (
    <div className="space-y-6 max-w-3xl">
      <div>
        <h2 className="text-xl sm:text-2xl font-semibold text-black tracking-tight">
          Account &amp; Workspace Settings
        </h2>
        <p className="text-sm text-neutral-600 mt-1">
          Manage your business profile, export saved research data, or delete your account.
        </p>
      </div>

      {/* Profile Form */}
      <form
        onSubmit={handleSave}
        className="p-4 sm:p-6 rounded-xl border border-neutral-200 bg-white space-y-4"
      >
        <h3 className="text-base font-semibold text-black">
          Business Profile
        </h3>
        {savedMsg && <p className="text-xs font-medium text-orange-600">{savedMsg}</p>}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label htmlFor="set-name" className="block text-xs text-neutral-700 mb-1">
              Display Name
            </label>
            <input
              id="set-name"
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="w-full h-10 px-3 rounded-lg border border-neutral-300 bg-white text-black text-sm focus:outline-none focus:ring-2 focus:ring-orange-600"
            />
          </div>
          <div>
            <label htmlFor="set-email" className="block text-xs text-neutral-700 mb-1">
              Account Email
            </label>
            <input
              id="set-email"
              readOnly
              value={profile.email}
              className="w-full h-10 px-3 rounded-lg border border-neutral-200 bg-neutral-100 text-sm text-neutral-600"
            />
          </div>
          <div>
            <label htmlFor="set-role" className="block text-xs text-neutral-700 mb-1">
              Role / Title
            </label>
            <input
              id="set-role"
              value={roleTitle}
              onChange={(e) => setRoleTitle(e.target.value)}
              className="w-full h-10 px-3 rounded-lg border border-neutral-300 bg-white text-black text-sm focus:outline-none focus:ring-2 focus:ring-orange-600"
            />
          </div>
          <div>
            <label htmlFor="set-biz" className="block text-xs text-neutral-700 mb-1">
              Studio / Company Name
            </label>
            <input
              id="set-biz"
              value={businessName}
              onChange={(e) => setBusinessName(e.target.value)}
              className="w-full h-10 px-3 rounded-lg border border-neutral-300 bg-white text-black text-sm focus:outline-none focus:ring-2 focus:ring-orange-600"
            />
          </div>
        </div>
        <div className="flex justify-end">
          <button
            type="submit"
            disabled={saving}
            className="min-h-[40px] px-4 py-2 rounded-lg bg-orange-600 hover:bg-orange-700 text-white text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer"
          >
            <Save className="w-3.5 h-3.5" />
            <span>{saving ? 'Saving...' : 'Save Profile'}</span>
          </button>
        </div>
      </form>

      {/* Data Export & Account Deletion */}
      <section className="p-4 sm:p-6 rounded-xl border border-neutral-200 bg-white space-y-4">
        <h3 className="text-base font-semibold text-black">
          Data Privacy &amp; Control
        </h3>
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="min-w-0">
            <p className="text-sm font-medium text-black">
              Export Account Data
            </p>
            <p className="text-xs text-neutral-600">
              Download prospects and research reports as JSON (API credentials excluded).
            </p>
          </div>
          <button
            type="button"
            onClick={handleExport}
            className="min-h-[40px] px-4 py-2 rounded-lg border border-neutral-300 bg-white text-black text-xs font-medium inline-flex items-center justify-center gap-1.5 hover:border-orange-600 hover:bg-orange-50 cursor-pointer shrink-0 self-start sm:self-auto"
          >
            <Download className="w-3.5 h-3.5 text-orange-600" />
            <span>Export JSON</span>
          </button>
        </div>

        <div className="pt-4 border-t border-neutral-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="min-w-0">
            <p className="text-sm font-medium text-black">
              Delete Account &amp; Data
            </p>
            <p className="text-xs text-neutral-600">
              Permanently deletes your user record, saved prospects, and encrypted API keys.
            </p>
          </div>
          <button
            type="button"
            onClick={() => setConfirmDeleteOpen(true)}
            className="min-h-[40px] px-4 py-2 rounded-lg bg-orange-600 hover:bg-orange-700 text-white text-xs font-medium inline-flex items-center justify-center gap-1.5 cursor-pointer shrink-0 self-start sm:self-auto"
          >
            <Trash2 className="w-3.5 h-3.5" />
            <span>Delete Account</span>
          </button>
        </div>
      </section>

      {confirmDeleteOpen && (
        <div
          className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Confirm delete account"
        >
          <div className="w-full max-w-md rounded-xl border border-neutral-200 bg-white p-6 space-y-4">
            <h3 className="text-base font-semibold text-black">
              Permanently Delete Account?
            </h3>
            <p className="text-xs text-neutral-600">
              This action cannot be undone. All saved prospects and encrypted keys for {profile.email} will be erased.
            </p>
            <div className="flex justify-end gap-3">
              <button
                type="button"
                onClick={() => setConfirmDeleteOpen(false)}
                className="px-4 py-2 rounded-lg border border-neutral-300 bg-white text-black text-xs font-medium cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleDeleteAccount}
                className="px-4 py-2 rounded-lg bg-orange-600 hover:bg-orange-700 text-white text-xs font-medium cursor-pointer"
              >
                Confirm Delete
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
