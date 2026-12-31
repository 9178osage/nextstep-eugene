'use client';

import { LockKeyhole } from 'lucide-react';
import { useEffect, useState, useSyncExternalStore, type FormEvent } from 'react';
import { AdminError, verifyPasscode } from '@/lib/adminClient';
import { DEMO_PASSCODE, type AppMode } from '@/lib/config';
import type { AdminState } from '@/lib/server/adminAuth';
import { KEYS, readRaw, removeKey, writeRaw } from '@/lib/storage';

const attemptsKey = KEYS.adminAttempts;
let unsaved: string | null = null;
const change = 'nse-admin-attempt';

function readAttempts(): { failures: number; until: number } {
  const raw = unsaved ?? readRaw(attemptsKey, 'session');
  if (raw) {
    try {
      const data = JSON.parse(raw);
      if (Number.isInteger(data?.failures) && Number.isFinite(data?.until)) return data;
    } catch {
      // Ignore a damaged session entry.
    }
  }
  return { failures: 0, until: 0 };
}

function recordFailure(throttled = false) {
  const failures = readAttempts().failures + 1;
  const raw = JSON.stringify(throttled || failures >= 5
    ? { failures: 0, until: Date.now() + 30_000 }
    : { failures, until: 0 });
  unsaved = writeRaw(attemptsKey, raw, 'session') ? null : raw;
  window.dispatchEvent(new Event(change));
}

function retryTime() {
  const { until } = readAttempts();
  return until > Date.now() ? until : 0;
}

function subscribe(listener: () => void) {
  let timer: number | undefined;
  function update() {
    window.clearTimeout(timer);
    const retryAt = retryTime();
    if (retryAt) timer = window.setTimeout(update, retryAt - Date.now());
    listener();
  }
  update();
  window.addEventListener(change, update);
  window.addEventListener('storage', update);
  return () => {
    window.clearTimeout(timer);
    window.removeEventListener(change, update);
    window.removeEventListener('storage', update);
  };
}

interface Props {
  adminState: AdminState;
  onUnlocked(passcode: string, mode: AppMode): void;
}

function problem(error: unknown): string {
  if (error instanceof AdminError) {
    if (error.kind === 'unauthorized') return "That passcode didn't work.";
    if (error.kind === 'rate_limited') return 'Too many tries. Please wait.';
    if (error.kind === 'disabled') return 'Admin is turned off. Check the server settings.';
    if (error.kind === 'missing_config') return `Set ${error.missing ?? 'the missing server setting'} and try again.`;
  }
  return "Couldn't sign in. Check your connection and try again.";
}

function sessionSnapshot() {
  return retryTime() || readRaw(KEYS.adminPasscode, 'session');
}

export function AdminLogin({ adminState, onUnlocked }: Props) {
  const [passcode, setPasscode] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const snapshot = useSyncExternalStore(subscribe, sessionSnapshot, () => null);
  const retryAt = typeof snapshot === 'number' ? snapshot : 0;
  const saved = typeof snapshot === 'string' ? snapshot : null;
  const restoring = Boolean(saved && !message && !retryAt);

  // Never show the workspace based on a stored passcode alone.
  useEffect(() => {
    if (!restoring || !saved || adminState === 'disabled') return;
    let active = true;
    verifyPasscode(saved).then(({ mode }) => {
      if (active) onUnlocked(saved, mode);
    }, (error) => {
      if (!active) return;
      removeKey(KEYS.adminPasscode, 'session');
      if (error instanceof AdminError && error.kind === 'rate_limited') recordFailure(true);
      setMessage(problem(error));
    });
    return () => { active = false; };
  }, [adminState, onUnlocked, restoring, saved]);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (busy || restoring || retryTime() || adminState === 'disabled') return;
    setBusy(true);
    setMessage('');
    try {
      const { mode } = await verifyPasscode(passcode);
      removeKey(attemptsKey, 'session');
      unsaved = null;
      writeRaw(KEYS.adminPasscode, passcode, 'session');
      onUnlocked(passcode, mode);
    } catch (error) {
      if (error instanceof AdminError && error.kind === 'unauthorized') recordFailure();
      if (error instanceof AdminError && error.kind === 'rate_limited') recordFailure(true);
      setMessage(problem(error));
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className="panel stack" onSubmit={submit}>
      <label className="field">
        Passcode
        <input type="password" autoComplete="current-password" required
          value={passcode} onChange={(e) => setPasscode(e.target.value)} />
      </label>
      {message && <p className="error" role="alert">{message}</p>}
      {retryAt > 0 && <p role="status">Wait 30 seconds, then try again.</p>}
      <button type="submit" className="btn primary" disabled={busy || restoring || retryAt > 0 || adminState === 'disabled'}>
        <LockKeyhole size={20} aria-hidden="true" />{busy || restoring ? 'Checking…' : 'Unlock'}
      </button>
      {adminState === 'demo' && <p className="notice">Demo mode: the passcode is {DEMO_PASSCODE}</p>}
    </form>
  );
}
