import 'server-only';
import type { Metadata } from 'next';
import { connection } from 'next/server';
import { AdminApp } from '@/components/admin/AdminApp';
import { APP_MODE } from '@/lib/config';
import { getAdminState } from '@/lib/server/adminAuth';

export const metadata: Metadata = {
  title: 'Admin',
  robots: { index: false, follow: false },
};

export default async function AdminPage() {
  await connection();
  const { state } = getAdminState();
  if (state === 'disabled') {
    return (
      <>
        <h1 className="py-4">Admin</h1>
        <p className="notice">Admin is turned off. Set ADMIN_PASSCODE (12+ characters) to turn it on.</p>
      </>
    );
  }
  return <AdminApp adminState={state} mode={APP_MODE} />;
}
