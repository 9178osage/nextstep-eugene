import { Check, Pencil, Plus, X } from 'lucide-react';
import { REPORT_PAGE_SIZE } from '@/lib/config';
import { formatPacificDateTime } from '@/lib/format';
import type { ReportStatus, Resource, StoredReport } from '@/lib/types';
import { CATEGORIES, REPORT_KIND_OPTIONS, REPORT_STATUSES } from '@/lib/vocab';

const labels: Record<ReportStatus, string> = { new: 'New', resolved: 'Done', dismissed: 'Dismissed' };

interface Props {
  reports: StoredReport[] | null;
  loading: boolean;
  offset?: number;
  total?: number;
  onPage?(offset: number): void;
  resourcesById: ReadonlyMap<string, Resource>;
  status: ReportStatus;
  onFilter(status: ReportStatus): void;
  onStatus(id: string, status: ReportStatus): void;
  onEditPlace(place: Resource): void;
  onCreatePlace(report: StoredReport): void;
}

export function ReportsInbox({
  reports, loading, resourcesById, status, onFilter, onStatus, onEditPlace, onCreatePlace,
  offset = 0, total = reports?.length ?? 0, onPage,
}: Props) {
  return (
    <section className="stack" aria-label="Reports inbox">
      <div className="actions">
        {REPORT_STATUSES.map((id) => (
          <button className="chip" key={id} aria-pressed={status === id} onClick={() => onFilter(id)}>
            {labels[id]}
          </button>
        ))}
      </div>
      {loading && <p role="status">Loading reports…</p>}
      {reports && (total > 0 || offset > 0) && (
        <div className="actions">
          {onPage && offset > 0 && (
            <button className="btn" onClick={() => onPage(Math.max(0, offset - REPORT_PAGE_SIZE))}>
              Previous page
            </button>
          )}
          <p role="status">
            {onPage && total > REPORT_PAGE_SIZE && offset < total
              ? `${offset + 1}–${Math.min(offset + REPORT_PAGE_SIZE, total)} of ${total} reports`
              : total === 1 ? '1 report' : `${total} reports`}
          </p>
          {onPage && offset + REPORT_PAGE_SIZE < total && (
            <button className="btn" onClick={() => onPage(offset + REPORT_PAGE_SIZE)}>Next page</button>
          )}
        </div>
      )}
      {reports?.length === 0 && <p className="panel" role="status">No reports here.</p>}
      {reports?.map((report) => {
        const { id, kind, resourceId, placeCategory, createdAt } = report;
        const place = resourceId ? resourcesById.get(resourceId) : undefined;
        const title = kind === 'new_place' ? report.placeName : place?.name ?? report.resourceName;
        const label = REPORT_KIND_OPTIONS.find((option) => option.kind === kind)?.label ?? 'New place';
        return (
          <article key={id} className="panel stack gap-2">
            <strong className="text-primary">{label}</strong>
            <h2>{title || 'Place no longer listed'}</h2>
            <p className="text-ink-muted">
              {Number.isFinite(Date.parse(createdAt))
                ? formatPacificDateTime(new Date(createdAt).toISOString()) : 'Date unknown'}
            </p>
            {placeCategory && <p>{CATEGORIES[placeCategory]}</p>}
            {report.placeAddress && <p>{report.placeAddress}</p>}
            {report.placeDetails && <p>{report.placeDetails}</p>}
            {report.placeHours && <p>Hours: {report.placeHours}</p>}
            {report.note && <p className="whitespace-pre-wrap">{report.note}</p>}
            {place && (
              <button className="btn" onClick={() => onEditPlace(place)}>
                <Pencil size={19} aria-hidden="true" />Edit place
              </button>
            )}
            {kind === 'new_place' && (
              <button className="btn" onClick={() => onCreatePlace(report)}>
                <Plus size={21} aria-hidden="true" />Create place
              </button>
            )}
            <div className="actions">
              {status !== 'resolved' && (
                <button className="btn primary" onClick={() => onStatus(id, 'resolved')}>
                  <Check size={20} aria-hidden="true" />Mark done
                </button>
              )}
              {status !== 'dismissed' && (
                <button className="btn" onClick={() => onStatus(id, 'dismissed')}>
                  <X size={20} aria-hidden="true" />Dismiss
                </button>
              )}
            </div>
          </article>
        );
      })}
    </section>
  );
}
