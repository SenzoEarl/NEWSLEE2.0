import { redirect } from 'next/navigation';
import { AdminLoginForm } from '@/components/AdminLoginForm';
import {
  ensureEnvBootstrapIfConfigured,
  getAdminSessionFromCookies,
  hasAnyAdminUser,
} from '@/lib/auth';
import { getConfig } from '@/lib/config';

export const dynamic = 'force-dynamic';

export default async function AdminLoginPage() {
  ensureEnvBootstrapIfConfigured();
  const session = await getAdminSessionFromCookies();
  if (session) {
    redirect('/admin');
  }
  const cfg = getConfig();
  return (
    <AdminLoginForm
      initialNeedsSetup={!hasAnyAdminUser()}
      bootstrapSecretRequired={Boolean(cfg.bootstrapSecret)}
    />
  );
}
