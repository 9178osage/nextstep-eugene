import { Bus, ChevronDown, CircleAlert, CircleCheck, Clock3, ExternalLink, Flag, MapPin, Navigation, Phone } from 'lucide-react';
import { daysBetween, directionsUrl, formatPacificDate, formatPhone, isStale, telHref } from '@/lib/format';
import { describeRanges, describeWeek, isInSeason } from '@/lib/hoursEngine';
import type { HoursSpec, LiveStatus, Resource } from '@/lib/types';
import { BARRIER_TAGS } from '@/lib/vocab';
import { categoryIcons, statusIcons } from './icons';

// The same icons recur on every card. Define their paths once in the list.
const cardIcons = { Bus, ChevronDown, CircleAlert, CircleCheck, Clock3, ExternalLink, Flag, MapPin, Navigation, Phone };

export function ResourceSymbols() {
  return (
    <svg aria-hidden="true" width="0" height="0" className="absolute">
      {Object.entries(cardIcons).map(([name, Icon]) => (
        <symbol key={name} id={`card-${name}`} viewBox="0 0 24 24"><Icon size={24} /></symbol>
      ))}
    </svg>
  );
}

function CardIcon({ name, size, className }: { name: keyof typeof cardIcons; size: number; className?: string }) {
  return (
    <svg aria-hidden="true" width={size} height={size} className={className}>
      <use href={`#card-${name}`} />
    </svg>
  );
}

interface Props {
  resource: Resource;
  status: LiveStatus | null;
  today: string | null;
  online: boolean;
  onReport(resource: Resource, trigger: HTMLElement): void;
}

function UpcomingChanges({ hours, today }: { hours: HoursSpec; today: string }) {
  if (hours.kind !== 'weekly' && hours.kind !== 'always') return null;
  const special = hours.kind === 'weekly' ? hours.specialHours ?? [] : [];
  const closed = new Set(hours.closedDates);
  const dates = [...new Set([...closed, ...special.map((range) => range.date)])]
    .filter((date) => date >= today && daysBetween(today, date) <= 30)
    .filter((date) => !hours.season || isInSeason(date, hours.season))
    .sort();
  if (!dates.length) return null;
  return (
    <div className="notice">
      <strong>Changes in the next 30 days</strong>
      {dates.map((date) => (
        <p key={date}>
          {formatPacificDate(date)} · {closed.has(date) ? 'Closed'
            : describeRanges(special.filter((range) => range.date === date))}
        </p>
      ))}
    </div>
  );
}

export function ResourceCard({ resource: r, status, today, online, onReport }: Props) {
  const Category = categoryIcons[r.categories[0]];
  const Status = status ? statusIcons[status.kind] : Clock3;
  const color = status?.kind === 'open' || status?.kind === 'always_open' ? 'text-open'
    : status?.kind === 'closing_soon' ? 'text-soon' : 'text-neutral';

  return (
    <article className="panel stack gap-3" aria-labelledby={`place-${r.id}`}>
      <div className="flex items-center gap-3">
        <span className="icon-tile"><Category aria-hidden="true" size={25} /></span>
        <h2 id={`place-${r.id}`}>{r.name}</h2>
      </div>
      <div>
        <span className={`badge ${color}`}>
          <Status aria-hidden="true" size={21} />{status?.label ?? 'Checking hours…'}
        </span>
        {r.hours.note && <p className="mt-2 text-ink-muted">{r.hours.note}</p>}
      </div>
      <p>{r.description}</p>
      {r.barriers.length > 0 && (
        <ul className="flex flex-wrap gap-x-4 gap-y-2">
          {r.barriers.map((id) => {
            const { tone, label } = BARRIER_TAGS[id];
            const icon = tone === 'ok' ? 'CircleCheck' : 'CircleAlert';
            return (
              <li key={id} className="tag">
                <CardIcon name={icon} className={tone === 'ok' ? 'text-open' : 'text-soon'} size={20} />
                {label}
              </li>
            );
          })}
        </ul>
      )}
      {r.eligibilityNote && <p>{r.eligibilityNote}</p>}
      {r.address && <p className="flex gap-2 text-ink-muted"><CardIcon name="MapPin" className="mt-1" size={21} />{r.address}</p>}
      {r.transit && (
        <p className="flex gap-2 text-ink-muted">
          <CardIcon name="Bus" className="mt-1" size={21} />LTD {r.transit.routes.join(', ')}
          {r.transit.stop && ' · ' + r.transit.stop}
        </p>
      )}
      <details>
        <summary className="flex justify-between border-y border-line">
          <span className="flex items-center gap-2"><CardIcon name="Clock3" size={20} />See hours</span>
          <CardIcon name="ChevronDown" className="disclosure" size={20} />
        </summary>
        {today && <UpcomingChanges hours={r.hours} today={today} />}
        <dl className="py-2">
          {describeWeek(r.hours).map(({ day, label, text }) => (
            <div key={day} className="grid grid-cols-[3rem_1fr] gap-2 py-1">
              <dt className="font-semibold">{label}</dt><dd>{text}</dd>
            </div>
          ))}
        </dl>
      </details>
      {today && isStale(r.lastVerified, today) && <p className="notice">This info may be old. Call first if you can.</p>}
      {(r.phone || r.address || r.website) && (
        <div className="actions">
          {r.phone && (
            <a className="btn primary" href={telHref(r.phone)} aria-label={`Call ${r.name}, ${formatPhone(r.phone)}`}>
              <CardIcon name="Phone" size={20} />Call
            </a>
          )}
          {r.address && (
            <a className="btn" href={directionsUrl(r.address)} target="_blank" rel="noopener noreferrer">
              <CardIcon name="Navigation" size={19} />
              <span>Bus directions{!online && <span className="block font-normal">Needs internet</span>}</span>
            </a>
          )}
          {r.website && (
            <a className="btn" href={r.website} target="_blank" rel="noopener noreferrer"
              aria-label={`Website for ${r.name}${online ? '' : '. Needs internet'}`}>
              <CardIcon name="ExternalLink" size={19} />
              <span>Website{!online && <span className="block font-normal">Needs internet</span>}</span>
            </a>
          )}
        </div>
      )}
      <div className="flex flex-wrap items-center justify-between gap-x-3">
        <p className="text-neutral">Info checked {formatPacificDate(r.lastVerified)}</p>
        <button onClick={(e) => onReport(r, e.currentTarget)}><CardIcon name="Flag" size={18} />Report a problem</button>
      </div>
    </article>
  );
}
