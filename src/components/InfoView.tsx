'use client';

import { useState } from 'react';
import { CircleCheck, CircleAlert, Download, Plus, Send, ShieldCheck, Smartphone, Trash2 } from 'lucide-react';
import { APP_MODE } from '@/lib/config';
import { useResources } from '@/lib/dataService';
import { formatPacificDateTime } from '@/lib/format';
import {
  clearInstallPrompt, useInstallPrompt, useOfflineReady, useOnline, usePendingCount, useStandalone,
} from '@/lib/hooks';
import { queue, waitingForReportQuota } from '@/lib/offlineQueue';
import { clearAppData } from '@/lib/storage';
import { ConfirmDialog } from './ConfirmDialog';
import { useReportModal } from './ReportModalProvider';
import { PageTitle } from './icons';

export function InfoView() {
  const online = useOnline();
  const ready = useOfflineReady();
  const { resources, fetchedAt } = useResources();
  const pending = usePendingCount();
  const installed = useStandalone();
  const install = useInstallPrompt();
  const { openReport } = useReportModal();
  const [confirm, setConfirm] = useState(false);
  const [clearing, setClearing] = useState(false);
  const [sending, setSending] = useState(false);
  const [sent, setSent] = useState<'sent' | 'dropped' | 'waiting' | null>(null);
  const Icon = ready ? CircleCheck : CircleAlert;

  async function sendNow() {
    setSending(true);
    const { kept, dropped } = await queue.flush();
    setSending(false);
    setSent(dropped.length ? 'dropped' : kept.length ? 'waiting' : 'sent');
  }

  async function installApp() {
    if (!install) return;
    try {
      await install.prompt();
      await install.userChoice;
    } catch {
      // The manual instructions remain available if the browser declines the prompt.
    } finally {
      clearInstallPrompt();
    }
  }

  const stats = [
    ['Connection', online ? 'Online' : 'Offline'],
    ['Saved places', resources.length],
    ['Saved on', fetchedAt ? formatPacificDateTime(fetchedAt) : 'No date yet'],
    ['Reports to send', pending],
  ];

  return (
    <>
      <PageTitle>Info &amp; Offline</PageTitle>
      <div className="stack">
        <section className="panel stack">
          <h2>On this phone</h2>
          <p className="notice flex items-start gap-2" aria-live="polite">
            <Icon className={ready ? 'text-open' : 'text-primary'} aria-hidden="true" />
            {ready ? 'Ready to use offline' : 'Not ready for offline yet. Open the app once with internet.'}
          </p>
          <dl className="divide-y divide-line">
            {stats.map(([label, value]) => (
              <div key={label} className="flex gap-2 justify-between py-2">
                <dt className="text-ink-muted">{label}</dt><dd className="font-semibold text-right">{value}</dd>
              </div>
            ))}
          </dl>
          {online && pending > 0 && (
            <button className="btn" onClick={sendNow} disabled={sending}>
              <Send aria-hidden="true" size={20} />{sending ? 'Sending…' : 'Send now'}
            </button>
          )}
          {sent && (
            <p role="status">
              {sent === 'dropped' ? 'Some reports did not go through. Please try again.'
                : sent === 'sent' || !pending ? 'Reports sent.'
                : APP_MODE === 'local' ? 'Free up space on this phone, then try again.'
                : waitingForReportQuota() ? "We're busy. Keep this page open. We'll try again in a minute."
                : 'Check your connection and try again.'}
            </p>
          )}
        </section>
        <section className="panel stack">
          {installed ? <h2>Installed on this phone</h2> : (
            <>
              <h2 className="flex items-center gap-2"><Smartphone aria-hidden="true" />Add to your home screen</h2>
              {install && (
                <button className="btn primary" onClick={installApp}>
                  <Download size={20} aria-hidden="true" />Install app
                </button>
              )}
              <p><strong>iPhone</strong><br />In Safari, tap Share. Tap “Add to Home Screen,” then tap Add.</p>
              <p><strong>Android</strong><br />In Chrome, open the menu. Tap “Install app” or “Add to Home screen.”</p>
            </>
          )}
        </section>
        <section className="panel stack">
          <h2>Know a place that can help?</h2>
          <button className="btn primary" onClick={(e) => openReport({ mode: 'new_place' }, e.currentTarget)}>
            <Plus size={22} aria-hidden="true" />Suggest a place
          </button>
        </section>
        <section className="panel stack">
          <h2 className="flex items-center gap-2"><ShieldCheck aria-hidden="true" />Your privacy</h2>
          <p>No sign-up needed. Your plan and screen settings stay on this phone. We don&apos;t track where you are.</p>
          <p>Only share facts about a place in reports. Leave out your name and personal details.</p>
          <button className="btn" onClick={() => setConfirm(true)}>
            <Trash2 aria-hidden="true" size={20} />Clear my data on this phone
          </button>
        </section>
      </div>
      <ConfirmDialog open={confirm} title="Clear your data?" busy={clearing}
        confirmLabel={clearing ? 'Clearing…' : 'Clear data'}
        body={<>
          <p>This deletes your plan, settings, saved places, local changes, reports and offline files. Open the app online to save places again.</p>
          {pending > 0 && <strong>You will also lose {pending} unsent {pending === 1 ? 'report' : 'reports'}.</strong>}
        </>}
        onCancel={() => setConfirm(false)} onConfirm={async () => {
          setClearing(true);
          await clearAppData();
          location.reload();
        }} />
    </>
  );
}
