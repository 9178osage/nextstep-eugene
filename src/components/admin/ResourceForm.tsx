import { useEffect, useRef, useState, type FormEvent } from 'react';
import { AdminError } from '@/lib/adminClient';
import { generateResourceId, normalizePhoneInput } from '@/lib/format';
import { pacificToday, validateHours } from '@/lib/hoursEngine';
import type { HoursSpec, Resource, StoredReport, ValidationIssue } from '@/lib/types';
import { validateResource } from '@/lib/validation';
import { BARRIER_TAG_IDS, BARRIER_TAGS, CATEGORIES, CATEGORY_IDS } from '@/lib/vocab';
import { Field } from './Field';
import { HoursEditor } from './HoursEditor';

type Draft = Omit<Resource, 'id'> & { id?: string };

export function newPlace(report?: StoredReport): Draft {
  return {
    name: report?.placeName ?? '',
    categories: report?.placeCategory ? [report.placeCategory] : [],
    address: report?.placeAddress,
    description: report?.placeDetails ?? '',
    hours: { kind: 'varies', note: report?.placeHours },
    barriers: [],
    sourceUrl: '',
    lastVerified: '',
    published: false,
  };
}

interface Props {
  initial: Draft;
  existingIds: ReadonlySet<string>;
  onSave(resource: Resource): Promise<void>;
  onSaveError?(error: unknown): string;
  onCancel(): void;
}

function toggle<T>(items: T[], item: T) {
  return items.includes(item) ? items.filter((id) => id !== item) : [...items, item];
}

function cleanHours(hours: HoursSpec): HoursSpec {
  const start = hours.season?.start.trim() ?? '';
  const end = hours.season?.end.trim() ?? '';
  const cleaned = {
    ...hours,
    note: hours.note?.trim() || undefined,
    season: start || end ? { start, end } : undefined,
  };
  if ('closedDates' in cleaned && !cleaned.closedDates?.length) delete cleaned.closedDates;
  return cleaned;
}

export function ResourceForm({ initial, existingIds, onSave, onSaveError, onCancel }: Props) {
  const [draft, setDraft] = useState(initial);
  const [routes, setRoutes] = useState(initial.transit?.routes.join(', ') ?? '');
  const [stop, setStop] = useState(initial.transit?.stop ?? '');
  const [issues, setIssues] = useState<ValidationIssue[]>([]);
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const title = useRef<HTMLHeadingElement>(null);
  const form = useRef<HTMLFormElement>(null);
  const focusInvalid = useRef(false);
  const [taken, setTaken] = useState<string[]>([]);
  // A failed local write can leave an in-memory copy. A retry must target the same ID.
  const [localId, setLocalId] = useState<string>();
  const id = initial.id ?? localId ?? generateResourceId(draft.name, new Set([...existingIds, ...taken]));

  useEffect(() => { title.current?.focus(); }, []);
  useEffect(() => {
    if (!focusInvalid.current) return;
    focusInvalid.current = false;
    form.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus();
  }, [issues]);

  function changeHours(hours: HoursSpec) {
    setDraft({ ...draft, hours });
    // Paths include row indices, so recalculate errors after an edit or removal.
    const other = issues.filter(({ path }) => !path.startsWith('hours.'));
    if (other.length !== issues.length) setIssues([...other, ...validateHours(cleanHours(hours))]);
  }

  async function save(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    const phone = draft.phone?.trim();
    const routeList = initial.transit && routes === initial.transit.routes.join(', ')
      ? initial.transit.routes
      : routes.split(',').map((route) => route.trim()).filter(Boolean);
    const transit = routeList.length || stop.trim()
      ? { routes: routeList, stop: stop.trim() || undefined } : undefined;
    const result = validateResource({
      ...draft, id, transit,
      hours: cleanHours(draft.hours),
      name: draft.name.trim(),
      description: draft.description.trim(),
      address: draft.address?.trim() || undefined,
      website: draft.website?.trim() || undefined,
      phone: phone ? normalizePhoneInput(phone) ?? phone : undefined,
      eligibilityNote: draft.eligibilityNote?.trim() || undefined,
      sourceUrl: draft.sourceUrl.trim(),
    });
    setMessage('');
    if (!result.ok) {
      focusInvalid.current = true;
      setIssues(result.issues);
      return;
    }
    setIssues([]);
    setBusy(true);
    try {
      await onSave(result.value);
    } catch (error) {
      if (error instanceof AdminError) {
        if (error.kind === 'storage') setLocalId(id);
        if (error.kind === 'id_taken' && !initial.id) {
          setTaken((ids) => [...ids, id]);
          setMessage('That ID is in use. We picked a new one. Save again to use it.');
          return;
        }
        if (error.kind === 'invalid' && error.issues.length) {
          const body = error.issues.find((issue) => issue.path === 'body');
          if (body) setMessage(body.message);
          else {
            focusInvalid.current = true;
            setIssues(error.issues);
          }
          return;
        }
      }
      setMessage(onSaveError?.(error) ?? "Couldn't save. Check your connection and try again.");
    } finally {
      setBusy(false);
    }
  }

  const error = (path: string) => issues.find((item) => item.path === path)?.message;
  const text = (path: 'name' | 'description' | 'address' | 'phone' | 'website' | 'eligibilityNote' | 'sourceUrl' | 'lastVerified') => ({
    path, issues, value: draft[path], onChange: (value: string) => setDraft({ ...draft, [path]: value }),
  });

  return (
    <form ref={form} onSubmit={save} noValidate>
      <fieldset className="stack min-w-0" disabled={busy}>
        <div className="flex justify-between items-center">
          <h2 tabIndex={-1} ref={title}>{initial.id ? 'Edit place' : 'Add place'}</h2>
          <button type="button" onClick={onCancel}>Cancel</button>
        </div>
        <div className="panel stack">
          <Field label="Name" {...text('name')} />
          <Field label="Place ID" path="id" issues={issues} value={id} />
          <fieldset>
            <legend className="font-bold">Categories</legend>
            {CATEGORY_IDS.map((key, index) => (
              <label className="check-row" key={key}>
                <input type="checkbox" checked={draft.categories.includes(key)}
                  aria-invalid={index === 0 && Boolean(error('categories'))}
                  onChange={() => setDraft({ ...draft, categories: toggle(draft.categories, key) })} />
                {CATEGORIES[key]}
              </label>
            ))}
            {error('categories') && <p className="error">{error('categories')}</p>}
          </fieldset>
          <Field label="Description" type="textarea" {...text('description')} />
          <Field label="Address" {...text('address')} />
          <Field label="Phone" type="tel" {...text('phone')} />
          <Field label="Website" type="url" {...text('website')} />
        </div>
        <HoursEditor value={draft.hours} issues={issues} onChange={changeHours} />
        <div className="panel stack">
          <fieldset>
            <legend className="font-bold">Access and rules</legend>
            {BARRIER_TAG_IDS.map((key) => (
              <label className="check-row" key={key}>
                <input type="checkbox" checked={draft.barriers.includes(key)}
                  onChange={() => setDraft({ ...draft, barriers: toggle(draft.barriers, key) })} />
                {BARRIER_TAGS[key].label}
              </label>
            ))}
          </fieldset>
          <Field label="Who can use this place" type="textarea" {...text('eligibilityNote')} />
          <Field label="Bus routes (use commas)" path="transit.routes" value={routes}
            onChange={setRoutes} issues={issues} />
          <Field label="Bus stop" path="transit.stop" value={stop} onChange={setStop} issues={issues} />
        </div>
        <div className="panel stack">
          <h3>Source and review</h3>
          <Field label="Source URL" type="url" {...text('sourceUrl')} />
          <Field label="Last verified" type="date" {...text('lastVerified')} />
          <button className="btn" type="button"
            onClick={() => setDraft({ ...draft, lastVerified: pacificToday(new Date()) })}>
            Use today’s date
          </button>
          <label className="check-row">
            <input type="checkbox" checked={draft.published}
              onChange={(e) => setDraft({ ...draft, published: e.target.checked })} />
            Published
          </label>
        </div>
        {issues.length > 0 && <p className="error" role="alert">Check the fields marked above and try again.</p>}
        {message && <p className="error" role="alert">{message}</p>}
        <div className="actions">
          <button type="button" className="btn" onClick={onCancel}>Cancel</button>
          <button type="submit" className="btn primary">{busy ? 'Saving…' : 'Save'}</button>
        </div>
      </fieldset>
    </form>
  );
}
