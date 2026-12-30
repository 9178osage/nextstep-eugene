import { BadgeCheck, Pencil, Plus } from 'lucide-react';
import { formatPacificDate, isStale } from '@/lib/format';
import { useNow } from '@/lib/hooks';
import { pacificToday } from '@/lib/hoursEngine';
import type { Resource } from '@/lib/types';
import { CATEGORIES } from '@/lib/vocab';

interface Props {
  resources: Resource[];
  onEdit(resource?: Resource): void;
  onSave(resource: Resource): void;
}

export function ResourceList({ resources, onEdit, onSave }: Props) {
  const now = useNow();
  const today = now && pacificToday(now);
  return (
    <section className="stack" aria-label="All places">
      <div className="actions items-center">
        <h2 className="self-center">{resources.length} {resources.length === 1 ? 'place' : 'places'}</h2>
        <button className="btn primary" onClick={() => onEdit()}>
          <Plus aria-hidden="true" size={21} />Add place
        </button>
      </div>
      {resources.map((resource) => {
        const { id, name, categories, published, lastVerified } = resource;
        return (
          <article className="panel stack gap-2" key={id} aria-labelledby={`admin-${id}`}>
            <h3 id={`admin-${id}`}>{name}</h3>
            <p className="text-ink-muted">{categories.map((key) => CATEGORIES[key]).join(' · ')}</p>
            <div className="flex flex-wrap gap-2">
              <span className={published ? 'badge text-open' : 'badge text-neutral'}>
                {published ? 'Published' : 'Unpublished'}
              </span>
              {today && isStale(lastVerified, today) && <span className="badge text-soon">Needs review</span>}
            </div>
            <p>Info checked {formatPacificDate(lastVerified)}</p>
            <div className="actions">
              <button className="btn" onClick={() => onEdit(resource)}>
                <Pencil size={19} aria-hidden="true" />Edit
              </button>
              <button className="btn" onClick={() => onSave({ ...resource, published: !published })}>
                {published ? 'Unpublish' : 'Publish'}
              </button>
              <button onClick={() => onSave({ ...resource, lastVerified: pacificToday(new Date()) })}>
                <BadgeCheck size={21} aria-hidden="true" />Mark verified today
              </button>
            </div>
          </article>
        );
      })}
    </section>
  );
}
