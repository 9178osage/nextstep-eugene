import { useRef, useState } from 'react';
import { Plus, Trash2 } from 'lucide-react';
import type { DayKey, HoursSpec, TimeRange, ValidationIssue } from '@/lib/types';
import { DAY_KEYS, DAY_LABELS } from '@/lib/vocab';
import { Field } from './Field';

interface Props {
  value: HoursSpec;
  onChange(hours: HoursSpec): void;
  issues: ValidationIssue[];
}

// Keep React keys in the editor, separate from values sent to the form and API.
type Row<T> = { key: number; value: T };
type Week = Partial<Record<DayKey, Row<TimeRange>[]>>;

function rows<T>(items: T[] = []): Row<T>[] {
  return items.map((value, key) => ({ key, value }));
}

function values<T>(items: Row<T>[]): T[] {
  return items.map(({ value }) => value);
}

function weeklyHours(week: Week) {
  const weekly: Partial<Record<DayKey, TimeRange[]>> = {};
  for (const day of DAY_KEYS) {
    const periods = week[day];
    if (periods?.length) weekly[day] = values(periods);
  }
  return weekly;
}

function PeriodFields({ prefix, range, issues, update }: {
  prefix: string;
  range: TimeRange;
  issues: ValidationIssue[];
  update(change: Partial<TimeRange>): void;
}) {
  return (
    <>
      <div className="grid gap-2 grid-cols-[repeat(auto-fit,minmax(8rem,1fr))]">
        <Field label="Opens" type="time" path={`${prefix}.open`} issues={issues}
          value={range.open} onChange={(open) => update({ open })} />
        <Field label="Closes" type="time" path={`${prefix}.close`} issues={issues}
          value={range.close === '24:00' ? '00:00' : range.close}
          onChange={(close) => update({ close })} />
      </div>
      <label className="check-row">
        <input type="checkbox" checked={range.close === '24:00'}
          onChange={(e) => update({ close: e.target.checked ? '24:00' : '' })} />
        Close at midnight (24:00)
      </label>
    </>
  );
}

export function HoursEditor({ value, onChange, issues }: Props) {
  // Retain fields if the moderator switches back to the earlier hours type.
  const [week, setWeek] = useState<Week>(() => {
    const initial: Week = {};
    if (value.kind === 'weekly') {
      for (const day of DAY_KEYS) initial[day] = rows(value.weekly[day]);
    }
    return initial;
  });
  const [special, setSpecial] = useState(() => rows(value.kind === 'weekly' ? value.specialHours : []));
  const [daysOff, setDaysOff] = useState(() => rows('closedDates' in value ? value.closedDates : []));
  const nextKey = useRef(-1);

  function add<T>(item: T): Row<T> {
    return { key: nextKey.current--, value: item };
  }

  function chooseKind(kind: string) {
    const common = { note: value.note, season: value.season };
    const closedDates = daysOff.length ? values(daysOff) : undefined;
    if (kind === 'weekly') {
      onChange({
        ...common, kind, weekly: weeklyHours(week), closedDates,
        specialHours: special.length ? values(special) : undefined,
      });
    }
    if (kind === 'always') onChange({ ...common, kind, closedDates });
    if (kind === 'appointment' || kind === 'varies') onChange({ ...common, kind });
  }

  function exceptions(periods: typeof special) {
    if (value.kind !== 'weekly') return;
    setSpecial(periods);
    onChange({ ...value, specialHours: periods.length ? values(periods) : undefined });
  }

  function ranges(day: DayKey, periods: Row<TimeRange>[]) {
    if (value.kind !== 'weekly') return;
    const next = { ...week, [day]: periods };
    setWeek(next);
    onChange({ ...value, weekly: weeklyHours(next) });
  }

  function closures(dates: Row<string>[]) {
    if (value.kind !== 'weekly' && value.kind !== 'always') return;
    setDaysOff(dates);
    onChange({ ...value, closedDates: dates.length ? values(dates) : undefined });
  }

  function season(key: 'start' | 'end', text: string) {
    const next = { start: '', end: '', ...value.season, [key]: text };
    onChange({ ...value, season: next.start || next.end ? next : undefined });
  }

  return (
    <section className="panel stack">
      <h3>Hours</h3>
      <label className="field">
        Hours type
        <select value={value.kind} onChange={(e) => chooseKind(e.target.value)}
          aria-invalid={value.kind === 'weekly' && issues.some((issue) => issue.path === 'hours.weekly')}>
          <option value="weekly">Weekly hours</option>
          <option value="always">Open 24/7</option>
          <option value="appointment">By appointment</option>
          <option value="varies">Hours change</option>
        </select>
      </label>
      {value.kind === 'weekly' && (
        <div>
          <p className="text-ink-muted mb-2">Use Pacific time. Leave days off blank. An earlier end time means the next day.</p>
          {issues.filter((issue) => issue.path === 'hours.weekly').map((error) => (
            <p key={error.path} className="error">{error.message}</p>
          ))}
          {DAY_KEYS.map((day) => {
            const label = DAY_LABELS[day];
            const periods = week[day] ?? [];
            return (
              <div key={day} className="border-t border-line py-1">
                <div className="flex justify-between items-center">
                  <strong>{label}</strong>
                  <button type="button" aria-label={`Add hours for ${label}`}
                    onClick={() => ranges(day, [...periods, add({ open: '', close: '' })])}>
                    <Plus size={20} aria-hidden="true" />Add hours
                  </button>
                </div>
                {periods.map(({ key, value: range }, index) => {
                  const prefix = `hours.weekly.${day}[${index}]`;
                  const update = (change: Partial<TimeRange>) =>
                    ranges(day, periods.map((row) => row.key === key ? { key, value: { ...range, ...change } } : row));
                  return (
                    <fieldset key={key} className="min-w-0 mb-2">
                      <legend className="sr-only">{label} hours {index + 1}</legend>
                      <PeriodFields prefix={prefix} range={range} issues={issues} update={update} />
                      <button type="button" aria-label={`Remove ${label} hours ${index + 1}`}
                        onClick={() => ranges(day, periods.filter((_, i) => i !== index))}>
                        <Trash2 size={19} aria-hidden="true" />Remove hours
                      </button>
                    </fieldset>
                  );
                })}
              </div>
            );
          })}
          <div className="border-t border-line pt-3">
            <p className="font-bold">Special hours</p>
            <p className="text-ink-muted">
              These replace all hours for that date. Add each time the place opens. Days off still apply.
            </p>
            {special.map(({ key, value: range }, index) => {
              const prefix = `hours.specialHours[${index}]`;
              const update = (change: Partial<typeof range>) =>
                exceptions(special.map((row) => row.key === key ? { key, value: { ...range, ...change } } : row));
              return (
                <fieldset key={key} className="min-w-0 mt-2">
                  <legend className="sr-only">Special hours {index + 1}</legend>
                  <Field label="Date" type="date" path={`${prefix}.date`} issues={issues}
                    value={range.date} onChange={(date) => update({ date })} />
                  <PeriodFields prefix={prefix} range={range} issues={issues} update={update} />
                  <button type="button" aria-label={`Remove special hours ${index + 1}`}
                    onClick={() => exceptions(special.filter((_, i) => i !== index))}>
                    <Trash2 size={19} aria-hidden="true" />Remove special hours
                  </button>
                </fieldset>
              );
            })}
            <button type="button" onClick={() => exceptions([...special, add({ date: '', open: '', close: '' })])}>
              <Plus aria-hidden="true" size={20} />Add special hours
            </button>
          </div>
        </div>
      )}
      <Field label="Hours note" type="textarea" path="hours.note" issues={issues} value={value.note}
        onChange={(note) => onChange({ ...value, note: note || undefined })} />
      <div>
        <p className="font-bold">Season (optional)</p>
        <p className="text-ink-muted">Use month and day, like 11-15.</p>
      </div>
      <div className="grid grid-cols-2 gap-2">
        <Field label="Start" path="hours.season.start" value={value.season?.start} issues={issues}
          onChange={(text) => season('start', text)} />
        <Field label="End" path="hours.season.end" value={value.season?.end} issues={issues}
          onChange={(text) => season('end', text)} />
      </div>
      {(value.kind === 'weekly' || value.kind === 'always') && (
        <div>
          {daysOff.map(({ key, value: date }, index) => (
            <div key={key} className="flex items-end gap-2">
              <Field label={`Day off ${index + 1}`} type="date" issues={issues}
                path={`hours.closedDates[${index}]`} value={date}
                onChange={(text) => closures(daysOff.map((row) => row.key === key ? { key, value: text } : row))} />
              <button type="button" aria-label={`Remove day off ${index + 1}`}
                onClick={() => closures(daysOff.filter((_, i) => i !== index))}>
                <Trash2 aria-hidden="true" size={21} />
              </button>
            </div>
          ))}
          <button type="button" onClick={() => closures([...daysOff, add('')])}>
            <Plus aria-hidden="true" size={20} />Add a day off
          </button>
        </div>
      )}
    </section>
  );
}
