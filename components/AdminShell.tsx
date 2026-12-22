/**
 * Shared neutral workspace shell for the NEWSLEE Admin Console.
 * Enforces session presence client-side while API routes enforce all auth/CSRF server-side.
 */

'use client';

import { useEffect, useState, type ReactNode } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import {
  Activity,
  BookOpen,
  KeyRound,
  LogOut,
  Menu,
  Newspaper,
  Radio,
  Settings,
  ShieldCheck,
  Webhook,
  X,
} from 'lucide-react';
import {
  adminFetch,
  buildAdminAuthHeaders,
  clearAdminMemoryCredentials,
  setAdminMemoryCredentials,
} from '@/lib/admin-client';

export interface AdminUserInfo {
  id: string;
  email: string;
  role: 'super_admin' | 'editor';
  mustChangePassword: boolean;
  mfaEnabled: boolean;
}

const ADMIN_NAV = [
  { href: '/admin', label: 'Overview', icon: Activity },
  { href: '/admin/sources', label: 'Sources', icon: Radio },
  { href: '/admin/provider-keys', label: 'Provider Keys', icon: KeyRound },
  { href: '/admin/clients', label: 'API Keys', icon: ShieldCheck },
  { href: '/admin/webhooks', label: 'Webhooks', icon: Webhook },
  { href: '/admin/audit', label: 'Audit Log', icon: Newspaper },
  { href: '/admin/settings', label: 'Settings', icon: Settings },
  { href: '/admin/help', label: 'Help & Guide', icon: BookOpen },
] as const;

export function buildAdminHeaders(csrfToken?: string): Record<string, string> {
  return buildAdminAuthHeaders(csrfToken, true);
}

interface AdminShellProps {
  title: string;
  subtitle?: string;
  actions?: ReactNode;
  children: (ctx: { user: AdminUserInfo; csrfToken: string }) => ReactNode;
}

export function AdminShell({ title, subtitle, actions, children }: AdminShellProps) {
  const pathname = usePathname();
  const router = useRouter();
  const [loading, setLoading] = useState(true);
  const [user, setUser] = useState<AdminUserInfo | null>(null);
  const [csrfToken, setCsrfToken] = useState('');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  useEffect(() => {
    let active = true;
    adminFetch('/api/admin/auth/me')
      .then((res) => res.json())
      .then((json: { data?: { authenticated: boolean; user?: AdminUserInfo; csrfToken?: string } }) => {
        if (!active) return;
        if (!json.data?.authenticated || !json.data.user) {
          clearAdminMemoryCredentials();
          router.replace('/admin/login');
          return;
        }
        setAdminMemoryCredentials({ csrfToken: json.data.csrfToken ?? '' });
        setUser(json.data.user);
        setCsrfToken(json.data.csrfToken ?? '');
        setLoading(false);
      })
      .catch(() => {
        if (active) {
          clearAdminMemoryCredentials();
          router.replace('/admin/login');
        }
      });
    return () => {
      active = false;
    };
  }, [router]);

  const handleLogout = async () => {
    await adminFetch('/api/admin/auth/logout', { method: 'POST' });
    clearAdminMemoryCredentials();
    router.replace('/admin/login');
  };

  if (loading || !user) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#f8f9fa] px-4">
        <div className="w-full max-w-sm space-y-3 border border-[#e5e7eb] bg-white p-6">
          <div className="h-5 w-32 animate-pulse bg-[#e5e7eb]" />
          <div className="h-3 w-full animate-pulse bg-[#f1f5f9]" />
          <div className="h-3 w-4/5 animate-pulse bg-[#f1f5f9]" />
        </div>
      </div>
    );
  }

  return (
    <div className="flex min-h-screen bg-[#f8f9fa] text-[#0f172a]">
      {/* Desktop Sidebar */}
      <aside className="hidden w-60 shrink-0 flex-col border-r border-[#e2e8f0] bg-white md:flex">
        <div className="flex h-16 items-center justify-between border-b border-[#e2e8f0] px-5">
          <Link href="/" className="font-serif text-lg font-semibold text-[#0f172a]">
            NEWSLEE
          </Link>
        </div>

        <nav aria-label="Admin navigation" className="flex-1 space-y-0.5 p-3">
          {ADMIN_NAV.map((item) => {
            const Icon = item.icon;
            const active =
              item.href === '/admin' ? pathname === '/admin' : pathname.startsWith(item.href);
            return (
              <Link
                key={item.href}
                href={item.href}
                className={`flex items-center gap-2.5 px-3 py-2 text-sm font-medium transition-colors ${
                  active
                    ? 'bg-[#0f172a] text-white'
                    : 'text-[#475569] hover:bg-[#f1f5f9] hover:text-[#0f172a]'
                }`}
              >
                <Icon className="h-4 w-4 shrink-0" />
                <span className="truncate">{item.label}</span>
              </Link>
            );
          })}
        </nav>

        <div className="border-t border-[#e2e8f0] p-4 space-y-3">
          <div className="text-xs">
            <p className="truncate font-medium text-[#0f172a]">{user.email}</p>
            <p className="text-[#64748b] capitalize">
              {user.role.replace('_', ' ')} · {user.mfaEnabled ? 'MFA active' : 'MFA off'}
            </p>
          </div>
          <div className="flex items-center gap-2">
            <Link
              href="/"
              className="flex-1 border border-[#cbd5e1] px-2.5 py-1.5 text-center text-xs font-medium text-[#334155] hover:bg-[#f1f5f9]"
            >
              Public site
            </Link>
            <button
              type="button"
              onClick={() => void handleLogout()}
              aria-label="Sign out"
              className="inline-flex items-center justify-center border border-[#cbd5e1] px-2.5 py-1.5 text-xs font-medium text-[#334155] hover:bg-[#fee2e2] hover:border-[#fca5a5] hover:text-[#991b1b]"
            >
              <LogOut className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      </aside>

      {/* Main Content */}
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="flex h-16 items-center justify-between gap-4 border-b border-[#e2e8f0] bg-white px-4 sm:px-6 lg:px-8">
          <div className="flex min-w-0 items-center gap-3">
            <button
              type="button"
              onClick={() => setMobileMenuOpen((prev) => !prev)}
              aria-label="Toggle admin menu"
              className="inline-flex h-9 w-9 items-center justify-center border border-[#e2e8f0] md:hidden"
            >
              {mobileMenuOpen ? <X className="h-4 w-4" /> : <Menu className="h-4 w-4" />}
            </button>
            <div className="min-w-0">
              <h1 className="truncate text-lg font-semibold text-[#0f172a]">{title}</h1>
              {subtitle && <p className="hidden truncate text-xs text-[#64748b] sm:block">{subtitle}</p>}
            </div>
          </div>

          {actions && <div className="flex items-center gap-2 shrink-0">{actions}</div>}
        </header>

        {mobileMenuOpen && (
          <nav
            aria-label="Mobile admin navigation"
            className="border-b border-[#e2e8f0] bg-white p-3 md:hidden"
          >
            <div className="grid grid-cols-2 gap-1">
              {ADMIN_NAV.map((item) => (
                <Link
                  key={item.href}
                  href={item.href}
                  onClick={() => setMobileMenuOpen(false)}
                  className="px-3 py-2 text-xs font-medium text-[#334155] hover:bg-[#f1f5f9]"
                >
                  {item.label}
                </Link>
              ))}
              <button
                type="button"
                onClick={() => void handleLogout()}
                className="px-3 py-2 text-left text-xs font-medium text-[#991b1b] hover:bg-[#fee2e2]"
              >
                Sign out
              </button>
            </div>
          </nav>
        )}

        <main className="mx-auto w-full max-w-6xl flex-1 p-4 sm:p-6 lg:p-8">
          {user.mustChangePassword && pathname !== '/admin/settings' && (
            <div
              role="alert"
              className="mb-6 flex flex-wrap items-center justify-between gap-3 border border-[#d97706]/40 bg-[#fffbeb] px-4 py-3 text-sm text-[#92400e]"
            >
              <span>You are using a bootstrap password. Change it and enroll MFA before continuing.</span>
              <Link
                href="/admin/settings"
                className="border border-[#92400e] px-3 py-1 text-xs font-medium hover:bg-[#92400e] hover:text-white"
              >
                Update security
              </Link>
            </div>
          )}

          {children({ user, csrfToken })}
        </main>
      </div>
    </div>
  );
}
