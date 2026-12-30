'use client';

import { Lock, MapPin, MessageSquare } from 'lucide-react';
import { useCallback, useEffect, useState, useSyncExternalStore } from 'react';
import {
  AdminError,
  createResource,
  listReports,
  listResourcesWithIssues,
  updateReport,
  updateResource,
} from '@/lib/adminClient';
import type { AppMode } from '@/lib/config';
import { getAllForAdmin } from '@/lib/dataService';
import {
  getLocalRevision,
  listLocalReports,
  saveLocalResource,
  subscribeLocalStore,
  updateLocalReportStatus,
} from '@/lib/localStore';
import type { AdminState } from '@/lib/server/adminAuth';
import { KEYS, removeKey } from '@/lib/storage';
import type { ReportStatus, Resource, StoredReport } from '@/lib/types';
import { AdminLogin } from './AdminLogin';
import { ReportsInbox } from './ReportsInbox';
import { newPlace, ResourceForm } from './ResourceForm';
import { ResourceList } from './ResourceList';

interface Props {
  adminState: AdminState;
  mode: AppMode;
}

export function AdminApp({ adminState, mode }: Props) {
  const [session, setSession] = useState({ passcode: '', mode });
  const unlock = useCallback((passcode: string, verifiedMode: AppMode) => {
    setSession({ passcode, mode: verifiedMode });
  }, []);
  const lock = useCallback(() => {
    removeKey(KEYS.adminPasscode, 'session');
    setSession({ passcode: '', mode });
  }, [mode]);

  return (
    <div className="stack pt-4">
      <div className="flex justify-between items-center">
        <h1>Admin</h1>
        {session.passcode && (
          <button className="btn" onClick={lock}><Lock size={20} aria-hidden="true" />Lock</button>
        )}
      </div>
      {session.passcode
        ? <Workspace {...session} lock={lock} />
        : <AdminLogin adminState={adminState} onUnlocked={unlock} />}
    </div>
  );
}

type CloudPlaces = Awaited<ReturnType<typeof listResourcesWithIssues>>;

function Workspace({ passcode, mode, lock }: { passcode: string; mode: AppMode; lock(): void }) {
  const local = mode === 'local';
  const [tab, setTab] = useState<'places' | 'reports'>('places');
  const [status, setStatus] = useState<ReportStatus>('new');
  const [editing, setEditing] = useState<ReturnType<typeof newPlace> | null>(null);
  const [cloud, setCloud] = useState<CloudPlaces | null>(null);
  const [inbox, setInbox] = useState<StoredReport[] | null>(null);
  const [retry, setRetry] = useState(0);
  const [problem, setProblem] = useState('');
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');

  // Local writes notify both this list and the public resource store.
  useSyncExternalStore(subscribeLocalStore, getLocalRevision, () => 0);
  const resources = local ? getAllForAdmin() : cloud?.resources;
  const reports = local && tab === 'reports' ? listLocalReports(status) : inbox;

  const failed = useCallback((error: unknown) => {
    if (error instanceof AdminError) {
      if (error.kind === 'unauthorized' || error.kind === 'disabled') return lock();
      if (error.kind === 'missing_config') {
        setProblem(`Set ${error.missing ?? 'the missing server setting'} and try again.`);
        return;
      }
    }
    setProblem("Couldn't load the list. Check your connection and try again.");
  }, [lock]);

  useEffect(() => {
    if (local) return;
    let active = true;
    listResourcesWithIssues(passcode).then(
      (result) => { if (active) setCloud(result); },
      (error) => { if (active) failed(error); },
    );
    return () => { active = false; };
  }, [local, passcode, failed, retry]);

  useEffect(() => {
    if (local || tab !== 'reports') return;
    let active = true;
    listReports(passcode, status).then(
      (result) => { if (active) setInbox(result); },
      (error) => { if (active) failed(error); },
    );
    return () => { active = false; };
  }, [local, tab, passcode, status, failed, retry]);

  async function savePlace(place: Resource, create = false) {
    if (local) {
      if (!saveLocalResource(place)) throw new Error('Local write failed');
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
      if (!updateLocalReportStatus(id, next, new Date())) throw new Error('Missing report');
    } else {
      await updateReport(passcode, id, next);
      setInbox((list) => list && list.filter((report) => report.id !== id));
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
      if (error instanceof AdminError && error.kind === 'unauthorized') lock();
      else setProblem("Couldn't save. Check your connection and try again.");
    } finally {
      setBusy(false);
    }
  }

  function edit(place = newPlace()) {
    setNotice('');
    setProblem('');
    setEditing(place);
  }

  function switchTab(next: 'places' | 'reports') {
    if (next === tab) return;
    setTab(next);
    setNotice('');
    setProblem('');
    setInbox(null);
  }

  const existingIds = new Set(resources?.map(({ id }) => id));
  for (const row of cloud?.invalid ?? []) if (row.id) existingIds.add(row.id);

  return (
    <>
      {local && <p className="notice">Local demo mode: changes stay in this browser.</p>}
      {editing ? (
        <ResourceForm initial={editing} existingIds={existingIds}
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
              resourcesById={new Map(resources.map((place) => [place.id, place]))}
              onFilter={(filter) => {
                if (filter !== status) { setStatus(filter); setInbox(null); setNotice(''); setProblem(''); }
              }}
              onEditPlace={edit} onCreatePlace={(report) => edit(newPlace(report))}
              onStatus={(id, next) => quickSave(() => saveStatus(id, next))} />
          ))}
        </fieldset>
      )}
    </>
  );
}
