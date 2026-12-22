'use client';

import { useEffect, useState, type FormEvent } from 'react';
import { AdminShell, type AdminUserInfo } from '@/components/AdminShell';
import { adminFetch, setAdminMemoryCredentials } from '@/lib/admin-client';
import type { AdminSettings } from '@/lib/schemas';

function AdminSettingsContent({ user }: { user: AdminUserInfo }) {
  const [settings, setSettings] = useState<AdminSettings | null>(null);
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [mfaSecret, setMfaSecret] = useState<string | null>(null);
  const [mfaUri, setMfaUri] = useState<string | null>(null);
  const [mfaCode, setMfaCode] = useState('');
  const [mfaActive, setMfaActive] = useState<boolean | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    adminFetch('/api/admin/settings')
      .then((res) => res.json())
      .then((json: { data?: { settings: AdminSettings } }) => {
        if (active && json.data) setSettings(json.data.settings);
      })
      .catch(() => {
        if (active) setError('Unable to load settings.');
      });
    return () => {
      active = false;
    };
  }, []);

  const saveSettings = async (e: FormEvent) => {
    e.preventDefault();
    if (!settings) return;
    setError(null);
    setNotice(null);
    const res = await adminFetch('/api/admin/settings', {
      method: 'PATCH',
      body: JSON.stringify({
        siteTitle: settings.siteTitle,
        cacheFreshMinutes: settings.cacheFreshMinutes,
        cacheStaleMinutes: settings.cacheStaleMinutes,
        aiRecommendationsEnabled: settings.aiRecommendationsEnabled,
        publicFeedEnabled: settings.publicFeedEnabled,
      }),
    });
    const json = (await res.json()) as { data?: { settings: AdminSettings }; error?: { message: string } };
    if (!res.ok) {
      setError(json.error?.message ?? 'Failed to save settings.');
      return;
    }
    if (json.data) setSettings(json.data.settings);
    setNotice('Settings saved.');
  };

  const handlePasswordChange = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setNotice(null);
    const res = await adminFetch('/api/admin/auth/change-password', {
      method: 'POST',
      body: JSON.stringify({ currentPassword, newPassword }),
    });
    const json = (await res.json()) as {
      data?: { sessionToken?: string; csrfToken?: string };
      error?: { message: string };
    };
    if (!res.ok) {
      setError(json.error?.message ?? 'Password change failed.');
      return;
    }
    setAdminMemoryCredentials({
      sessionToken: json.data?.sessionToken,
      csrfToken: json.data?.csrfToken,
    });
    setCurrentPassword('');
    setNewPassword('');
    setNotice('Password updated and previous sessions revoked.');
  };

  const setupMfa = async () => {
    setError(null);
    const res = await adminFetch('/api/admin/auth/mfa', {
      method: 'POST',
      body: JSON.stringify({ action: 'setup' }),
    });
    const json = (await res.json()) as { data?: { secret: string; uri: string }; error?: { message: string } };
    if (!res.ok || !json.data) {
      setError(json.error?.message ?? 'Unable to initialize MFA.');
      return;
    }
    setMfaSecret(json.data.secret);
    setMfaUri(json.data.uri);
  };

  const enableMfa = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    const res = await adminFetch('/api/admin/auth/mfa', {
      method: 'POST',
      body: JSON.stringify({ action: 'enable', code: mfaCode }),
    });
    const json = (await res.json()) as {
      data?: { sessionToken?: string; csrfToken?: string };
      error?: { message: string };
    };
    if (!res.ok) {
      setError(json.error?.message ?? 'MFA verification failed.');
      return;
    }
    setAdminMemoryCredentials({
      sessionToken: json.data?.sessionToken,
      csrfToken: json.data?.csrfToken,
    });
    setMfaActive(true);
    setMfaSecret(null);
    setMfaUri(null);
    setMfaCode('');
    setNotice('Two-factor authentication enabled and sessions rotated.');
  };

  const isMfaOn = mfaActive ?? user.mfaEnabled;

  return (
    <div className="space-y-6">
      {notice && <div className="border border-[#86efac] bg-[#f0fdf4] px-4 py-3 text-xs text-[#166534]">{notice}</div>}
      {error && <div role="alert" className="border border-[#fca5a5] bg-[#fef2f2] px-4 py-3 text-xs text-[#991b1b]">{error}</div>}

      {settings && (
        <form
          onSubmit={(e) => void saveSettings(e)}
          className="border border-[#e2e8f0] bg-white p-5 space-y-4"
        >
          <h2 className="text-sm font-semibold text-[#0f172a]">Platform configuration</h2>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <label className="text-xs">
              <span className="mb-1 block font-medium text-[#334155]">Site title</span>
              <input
                value={settings.siteTitle}
                onChange={(e) => setSettings({ ...settings, siteTitle: e.target.value })}
                className="w-full border border-[#cbd5e1] px-3 py-2 text-sm"
              />
            </label>
            <label className="text-xs">
              <span className="mb-1 block font-medium text-[#334155]">Fresh window (min)</span>
              <input
                type="number"
                min={5}
                max={60}
                value={settings.cacheFreshMinutes}
                onChange={(e) =>
                  setSettings({ ...settings, cacheFreshMinutes: Number(e.target.value) })
                }
                className="w-full border border-[#cbd5e1] px-3 py-2 text-sm font-mono tabular-nums"
              />
            </label>
            <label className="text-xs">
              <span className="mb-1 block font-medium text-[#334155]">Stale window (min)</span>
              <input
                type="number"
                min={5}
                max={60}
                value={settings.cacheStaleMinutes}
                onChange={(e) =>
                  setSettings({ ...settings, cacheStaleMinutes: Number(e.target.value) })
                }
                className="w-full border border-[#cbd5e1] px-3 py-2 text-sm font-mono tabular-nums"
              />
            </label>
          </div>
          <label className="flex items-center gap-2 text-xs text-[#334155]">
            <input
              type="checkbox"
              checked={settings.aiRecommendationsEnabled}
              onChange={(e) =>
                setSettings({ ...settings, aiRecommendationsEnabled: e.target.checked })
              }
            />
            Enable optional AI-assisted recommendations (deterministic fallback when AI_MODEL is unset)
          </label>
          <button
            type="submit"
            className="bg-[#0f172a] px-4 py-2 text-xs font-medium text-white hover:bg-[#1e3a8a]"
          >
            Save settings
          </button>
        </form>
      )}

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <form
          onSubmit={(e) => void handlePasswordChange(e)}
          className="border border-[#e2e8f0] bg-white p-5 space-y-4"
        >
          <h2 className="text-sm font-semibold text-[#0f172a]">Change password</h2>
          <label className="block text-xs">
            <span className="mb-1 block font-medium text-[#334155]">Current password</span>
            <input
              type="password"
              required
              value={currentPassword}
              onChange={(e) => setCurrentPassword(e.target.value)}
              className="w-full border border-[#cbd5e1] px-3 py-2 text-sm"
            />
          </label>
          <label className="block text-xs">
            <span className="mb-1 block font-medium text-[#334155]">New password (12+ chars)</span>
            <input
              type="password"
              required
              minLength={12}
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              className="w-full border border-[#cbd5e1] px-3 py-2 text-sm"
            />
          </label>
          <button
            type="submit"
            className="bg-[#0f172a] px-4 py-2 text-xs font-medium text-white hover:bg-[#1e3a8a]"
          >
            Update password
          </button>
        </form>

        <section className="border border-[#e2e8f0] bg-white p-5 space-y-4">
          <h2 className="text-sm font-semibold text-[#0f172a]">
            Two-factor authentication (TOTP)
          </h2>
          <p className="text-xs text-[#64748b]">
            Status: <strong className="text-[#0f172a]">{isMfaOn ? 'Enabled' : 'Not enrolled'}</strong>
          </p>

          {!mfaSecret && !isMfaOn && (
            <button
              type="button"
              onClick={() => void setupMfa()}
              className="border border-[#0f172a] px-4 py-2 text-xs font-medium text-[#0f172a] hover:bg-[#0f172a] hover:text-white"
            >
              Generate authenticator secret
            </button>
          )}

          {mfaSecret && (
            <form onSubmit={(e) => void enableMfa(e)} className="space-y-3 text-xs">
              <div>
                <p className="mb-1 font-medium text-[#334155]">Secret key:</p>
                <code className="block break-all border border-[#e2e8f0] bg-[#f8fafc] p-2 font-mono">
                  {mfaSecret}
                </code>
              </div>
              {mfaUri && (
                <p className="break-all text-[11px] text-[#64748b] font-mono">{mfaUri}</p>
              )}
              <label className="block">
                <span className="mb-1 block font-medium text-[#334155]">Verify 6-digit code</span>
                <input
                  required
                  maxLength={6}
                  value={mfaCode}
                  onChange={(e) => setMfaCode(e.target.value)}
                  className="w-full max-w-[160px] border border-[#cbd5e1] px-3 py-2 font-mono text-sm tracking-widest"
                />
              </label>
              <button
                type="submit"
                className="bg-[#0f172a] px-4 py-2 font-medium text-white hover:bg-[#1e3a8a]"
              >
                Enable MFA
              </button>
            </form>
          )}
        </section>
      </div>
    </div>
  );
}

export default function AdminSettingsPage() {
  return (
    <AdminShell
      title="Settings & Security"
      subtitle="Platform cache parameters, password rotation, and TOTP MFA enrollment"
    >
      {({ user }) => <AdminSettingsContent user={user} />}
    </AdminShell>
  );
}
