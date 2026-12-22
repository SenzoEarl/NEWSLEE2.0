'use client';

import { useState, type FormEvent } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { setAdminMemoryCredentials } from '@/lib/admin-client';

interface AdminLoginFormProps {
  initialNeedsSetup: boolean;
  bootstrapSecretRequired: boolean;
}

export function AdminLoginForm({
  initialNeedsSetup,
  bootstrapSecretRequired,
}: AdminLoginFormProps) {
  const router = useRouter();
  const [email, setEmail] = useState('senzo.e.maseko@gmail.com');
  const [password, setPassword] = useState('');
  const [bootstrapSecret, setBootstrapSecret] = useState('');

  const [challengeId, setChallengeId] = useState<string | null>(null);
  const [mfaCode, setMfaCode] = useState('');

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSetup = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const res = await fetch('/api/internal/bootstrap', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email,
          password,
          ...(bootstrapSecret ? { secret: bootstrapSecret } : {}),
        }),
      });
      const json = (await res.json()) as {
        data?: { sessionToken?: string; csrfToken?: string };
        error?: { message: string };
      };
      if (!res.ok) throw new Error(json.error?.message ?? 'Setup failed.');
      setAdminMemoryCredentials({
        sessionToken: json.data?.sessionToken,
        csrfToken: json.data?.csrfToken,
      });
      router.replace('/admin');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to complete setup.');
    } finally {
      setBusy(false);
    }
  };

  const handleLogin = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const res = await fetch('/api/admin/auth/login', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, password }),
      });
      const json = (await res.json()) as {
        data?: {
          mfaRequired?: boolean;
          challengeId?: string;
          sessionToken?: string;
          csrfToken?: string;
        };
        error?: { message: string };
      };
      if (!res.ok) throw new Error(json.error?.message ?? 'Invalid credentials.');
      if (json.data?.mfaRequired && json.data.challengeId) {
        setChallengeId(json.data.challengeId);
        return;
      }
      setAdminMemoryCredentials({
        sessionToken: json.data?.sessionToken,
        csrfToken: json.data?.csrfToken,
      });
      router.replace('/admin');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Sign-in failed.');
    } finally {
      setBusy(false);
    }
  };

  const handleMfaVerify = async (e: FormEvent) => {
    e.preventDefault();
    if (!challengeId) return;
    setBusy(true);
    setError(null);
    try {
      const res = await fetch('/api/admin/auth/mfa/verify', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ challengeId, code: mfaCode }),
      });
      const json = (await res.json()) as {
        data?: { sessionToken?: string; csrfToken?: string };
        error?: { message: string };
      };
      if (!res.ok) throw new Error(json.error?.message ?? 'Invalid authentication code.');
      setAdminMemoryCredentials({
        sessionToken: json.data?.sessionToken,
        csrfToken: json.data?.csrfToken,
      });
      router.replace('/admin');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'MFA verification failed.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex min-h-screen flex-col items-center justify-center bg-[#f8f9fa] px-4 py-12">
      <div className="w-full max-w-md border border-[#e2e8f0] bg-white p-8">
        <div className="mb-6">
          <Link href="/" className="font-serif text-xl font-semibold text-[#0f172a]">
            NEWSLEE
          </Link>
          <h1 className="mt-4 text-xl font-semibold text-[#0f172a]">
            {challengeId
              ? 'Verify two-factor code'
              : initialNeedsSetup
                ? 'Initial administrator setup'
                : 'Admin sign in'}
          </h1>
          <p className="mt-1 text-xs leading-relaxed text-[#64748b]">
            {challengeId
              ? 'Enter the 6-digit code from your authenticator app.'
              : initialNeedsSetup
                ? 'No administrator account exists yet. Create the primary account with a password of at least 12 characters. This endpoint locks itself permanently once claimed.'
                : 'Authenticate to manage sources, encrypted provider keys, API keys, webhooks, and audit logs.'}
          </p>
        </div>

        {error && (
          <div role="alert" className="mb-4 border border-[#fca5a5] bg-[#fef2f2] px-3.5 py-2.5 text-xs text-[#991b1b]">
            {error}
          </div>
        )}

        {challengeId ? (
          <form onSubmit={handleMfaVerify} className="space-y-4">
            <label className="block text-xs">
              <span className="mb-1 block font-medium text-[#334155]">6-digit code</span>
              <input
                type="text"
                inputMode="numeric"
                maxLength={6}
                required
                value={mfaCode}
                onChange={(e) => setMfaCode(e.target.value)}
                className="w-full border border-[#cbd5e1] px-3 py-2 font-mono text-sm tracking-widest"
              />
            </label>
            <button
              type="submit"
              disabled={busy}
              className="w-full bg-[#0f172a] py-2.5 text-xs font-medium text-white hover:bg-[#1e3a8a] disabled:opacity-50"
            >
              {busy ? 'Verifying...' : 'Verify and sign in'}
            </button>
          </form>
        ) : (
          <form onSubmit={initialNeedsSetup ? handleSetup : handleLogin} className="space-y-4">
            <label className="block text-xs">
              <span className="mb-1 block font-medium text-[#334155]">Email address</span>
              <input
                type="email"
                required
                autoComplete="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="w-full border border-[#cbd5e1] px-3 py-2 text-sm text-[#0f172a]"
              />
            </label>
            <label className="block text-xs">
              <span className="mb-1 block font-medium text-[#334155]">
                {initialNeedsSetup ? 'Choose password (12+ characters)' : 'Password'}
              </span>
              <input
                type="password"
                required
                minLength={initialNeedsSetup ? 12 : 1}
                autoComplete={initialNeedsSetup ? 'new-password' : 'current-password'}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="w-full border border-[#cbd5e1] px-3 py-2 text-sm text-[#0f172a]"
              />
            </label>
            {initialNeedsSetup && bootstrapSecretRequired && (
              <label className="block text-xs">
                <span className="mb-1 block font-medium text-[#334155]">Bootstrap secret</span>
                <input
                  type="password"
                  required
                  value={bootstrapSecret}
                  onChange={(e) => setBootstrapSecret(e.target.value)}
                  className="w-full border border-[#cbd5e1] px-3 py-2 text-sm text-[#0f172a]"
                />
              </label>
            )}
            <button
              type="submit"
              disabled={busy}
              className="w-full bg-[#0f172a] py-2.5 text-xs font-medium text-white hover:bg-[#1e3a8a] disabled:opacity-50"
            >
              {busy
                ? 'Please wait...'
                : initialNeedsSetup
                  ? 'Claim admin account'
                  : 'Sign in'}
            </button>
          </form>
        )}

        <div className="mt-6 border-t border-[#e2e8f0] pt-4 text-center">
          <Link href="/" className="text-xs text-[#64748b] hover:text-[#0f172a]">
            Return to public edition
          </Link>
        </div>
      </div>
    </div>
  );
}
