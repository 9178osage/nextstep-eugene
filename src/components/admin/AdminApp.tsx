'use client';

import { Lock, MapPin, MessageSquare } from 'lucide-react';
import { useCallback, useEffect, useState, useSyncExternalStore } from 'react';
import {
  AdminError,
  createResource,
  listReportsPage,
  listResourcesWithIssues,
  updateReport,
  updateResource,
} from '@/lib/adminClient';
import { REPORT_PAGE_SIZE, type AppMode } from '@/lib/config';
import { getAllForAdmin } from '@/lib/dataService';
import {
  getLocalRevision,
  listLocalReports,
  saveLocalResource,
  subscribeLocalStore,
  updateLocalReportStatus,
} from '@/lib/localStore';
import type { AdminState } from '@/lib/server/adminAuth';
import { KEYS, removeKey, subscribeLocalChanges } from '@/lib/storage';
import type { ReportStatus, Resource } from '@/lib/types';
import { AdminLogin } from './AdminLogin';
import { ReportsInbox } from './ReportsInbox';
import { newPlace, ResourceForm } from './ResourceForm';
import { ResourceList } from './ResourceList';

interface Props {
  adminState: AdminState;
  mode: AppMode;
}

type LockReason = 'unauthorized' | 'disabled';

export function AdminApp({ adminState, mode }: Props) {
  const [session, setSession] = useState({ passcode: '', mode });
  const [reason, setReason] = useState<LockReason>();
  const unlock = useCallback((passcode: string, verifiedMode: AppMode) => {
    setReason(undefined);
    setSession({ passcode, mode: verifiedMode });
  }, []);
  const lock = useCallback((reason?: LockReason) => {
    removeKey(KEYS.adminPasscode, 'session');
    setReason(reason);
    setSession({ passcode: '', mode });
  }, [mode]);

  // A clear in another tab must also close this workspace and discard open drafts.
  useEffect(() => subscribeLocalChanges((key) => {
    if (key === null) lock();
  }), [lock]);

  return (
    <div className="stack pt-4">
      <div className="flex justify-between items-center">
        <h1>Admin</h1>
        {session.passcode && (
          <button className="btn" onClick={() => lock()}><Lock size={20} aria-hidden="true" />Lock</button>
        )}
      </div>
      {reason === 'unauthorized' && <p role="alert">Your passcode no longer works. Sign in again.</p>}
      {reason === 'disabled' && <p role="alert">Admin is turned off. Check the server settings.</p>}
      {session.passcode
        ? <Workspace {...session} lock={lock} />
        : <AdminLogin adminState={reason === 'disabled' ? 'disabled' : adminState} onUnlocked={unlock} />}
    </div>
  );
}

type CloudPlaces = Awaited<ReturnType<typeof listResourcesWithIssues>>;

function Workspace({ passcode, mode, lock }: { passcode: string; mode: AppMode; lock(reason: LockReason): void }) {
  const local = mode === 'local';
  const [tab, setTab] = useState<'places' | 'reports'>('places');
  const [status, setStatus] = useState<ReportStatus>('new');
  const [editing, setEditing] = useState<ReturnType<typeof newPlace> | null>(null);
  const [cloud, setCloud] = useState<CloudPlaces | null>(null);
  const [inbox, setInbox] = useState<Awaited<ReturnType<typeof listReportsPage>> | null>(null);
  const [offset, setOffset] = useState(0);
  const [inboxVersion, setInboxVersion] = useState(0);
  const [retry, setRetry] = useState(0);
  const [problem, setProblem] = useState('');
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');

  // Local writes notify both this list and the public resource store.
  useSyncExternalStore(subscribeLocalStore, getLocalRevision, () => 0);
  const resources = local ? getAllForAdmin() : cloud?.resources;
  const reports = local && tab === 'reports' ? listLocalReports(status) : inbox?.reports ?? null;

  const failureMessage = useCallback((error: unknown, loading = false): string => {
    if (error instanceof AdminError) {
      if (error.kind === 'unauthorized' || error.kind === 'disabled') {
        lock(error.kind);
        return '';
      }
      if (error.kind === 'missing_config') {
        return `Set ${error.missing ?? 'the missing server setting'} and try again.`;
      }
      if (error.kind === 'storage') return "Couldn't save. Free up space in this browser and try again.";
      if (error.kind === 'rate_limited') return 'Too many requests. Wait a bit and try again.';
      if (error.kind === 'local_mode') return 'The server is in local mode. Reload this page.';
      if (error.issues.length) return error.issues[0].message;
    }
    return loading
      ? "Couldn't load the list. Check your connection and try again."
      : "Couldn't save. Check your connection and try again.";
  }, [lock]);

  useEffect(() => {
    if (local) return;
    let active = true;
    listResourcesWithIssues(passcode).then(
      (result) => { if (active) setCloud(result); },
      (error) => { if (active) setProblem(failureMessage(error, true)); },
    );
    return () => { active = false; };
  }, [local, passcode, failureMessage, retry]);

  useEffect(() => {
    if (local || tab !== 'reports') return;
    let active = true;
    listReportsPage(passcode, status, offset).then(
      (result) => {
        if (!active) return;
        // Another moderator may have emptied the last page while we were reading it.
        if (offset && offset >= result.total) {
          setOffset(Math.max(0, Math.ceil(result.total / REPORT_PAGE_SIZE) - 1) * REPORT_PAGE_SIZE);
        } else setInbox(result);
      },
      (error) => { if (active) setProblem(failureMessage(error, true)); },
    );
    return () => { active = false; };
  }, [local, tab, passcode, status, offset, failureMessage, retry, inboxVersion]);

  async function savePlace(place: Resource, create = false) {
    if (local) {
      if (!saveLocalResource(place)) throw new AdminError('storage');
    } else {
      const saved = await (create ? createResource : updateResource)(passcode, place);
      setCloud((previous) => previous && {
        ...previous,
        resources: create
          ? [saved, ...previous.resources]
          : previous.resources.map((item) => item.id === saved.id ? saved : item),
      });
    }
    setEditing(null);
    setNotice(`Saved ${place.name}.`);
  }

  async function saveStatus(id: string, next: ReportStatus) {
    if (local) {
      if (!updateLocalReportStatus(id, next, new Date())) throw new AdminError('storage');
    } else {
      await updateReport(passcode, id, next);
      // Removing a row shifts the offset of every following row. Refill this page.
      setInbox(null);
      if (offset && inbox?.total === offset + 1) setOffset(offset - REPORT_PAGE_SIZE);
      setInboxVersion((version) => version + 1);
    }
    setNotice('Report updated.');
  }

  async function quickSave(action: () => Promise<void>) {
    setBusy(true);
    setProblem('');
    setNotice('');
    try {
      await action();
    } catch (error) {
      setProblem(failureMessage(error));
    } finally {
      setBusy(false);
    }
  }

  function edit(place = newPlace()) {
    setNotice('');
    setProblem('');
    setEditing(place);
  }

  function showPage(start: number) {
    setOffset(start);
    setNotice('');
    setProblem('');
    setInbox(null);
  }

  function switchTab(next: 'places' | 'reports') {
    if (next === tab) return;
    setTab(next);
    showPage(0);
  }

  const existingIds = new Set(resources?.map(({ id }) => id));
  for (const row of cloud?.invalid ?? []) if (row.id) existingIds.add(row.id);

  return (
    <>
      {local && <p className="notice">Local demo mode: changes stay in this browser.</p>}
      {editing ? (
        <ResourceForm initial={editing} existingIds={existingIds}
          onSaveError={failureMessage}
          onSave={(place) => savePlace(place, !editing.id)} onCancel={() => setEditing(null)} />
      ) : (
        <fieldset className="min-w-0 stack" disabled={busy}>
          <div className="actions">
            <button className="chip" disabled={!resources} aria-pressed={tab === 'places'}
              onClick={() => switchTab('places')}>
              <MapPin size={20} aria-hidden="true" />Places
            </button>
            <button className="chip" disabled={!resources} aria-pressed={tab === 'reports'}
              onClick={() => switchTab('reports')}>
              <MessageSquare size={20} aria-hidden="true" />Reports
            </button>
          </div>
          {problem && (
            <div role="alert" className="panel error">
              <p>{problem}</p>
              <button onClick={() => { setProblem(''); setRetry(retry + 1); }}>Reload list</button>
            </div>
          )}
          {notice && <p role="status" className="notice">{notice}</p>}
          {cloud?.invalid.map(({ index, id, issues }) => (
            <p key={index} className="error">Check {id ?? `row ${index + 1}`} in Supabase. {issues[0]?.message}</p>
          ))}
          {!resources && !problem && <p role="status">Loading places…</p>}
          {resources && (tab === 'places' ? (
            <ResourceList resources={resources} onEdit={edit} onSave={(place) => quickSave(() => savePlace(place))} />
          ) : (
            <ReportsInbox reports={reports} loading={!reports && !problem} status={status}
              offset={offset} total={inbox?.total ?? reports?.length ?? 0} onPage={local ? undefined : showPage}
              resourcesById={new Map(resources.map((place) => [place.id, place]))}
              onFilter={(filter) => {
                if (filter !== status) { setStatus(filter); showPage(0); }
              }}
              onEditPlace={edit} onCreatePlace={(report) => edit(newPlace(report))}
              onStatus={(id, next) => quickSave(() => saveStatus(id, next))} />
          ))}
        </fieldset>
      )}
    </>
  );
}
