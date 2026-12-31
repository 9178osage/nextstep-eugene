'use client';

import { useState } from 'react';
import { CloudOff, LayoutGrid, Phone } from 'lucide-react';
import { useResources } from '@/lib/dataService';
import { formatPacificDateTime } from '@/lib/format';
import { useNow, useOnline, useUrlCategory } from '@/lib/hooks';
import { getLiveStatus, pacificToday } from '@/lib/hoursEngine';
import { filterResources, sortByStatus } from '@/lib/resourceList';
import { CATEGORIES, CATEGORY_IDS } from '@/lib/vocab';
import { categoryIcons, PageTitle } from './icons';
import { ResourceCard, ResourceSymbols } from './ResourceCard';
import { useReportModal } from './ReportModalProvider';

export function GetHelpView() {
  const { resources, fetchedAt } = useResources();
  const { openReport } = useReportModal();
  const online = useOnline();
  const now = useNow();
  const today = now && pacificToday(now);
  const [category, setCategory] = useUrlCategory();
  const [openNow, setOpenNow] = useState(false);
  const items = resources.map((resource) => ({
    resource, status: now && getLiveStatus(resource.hours, now),
  }));
  const places = sortByStatus(filterResources(items, { category, openNow }));

  return (
    <>
      <ResourceSymbols />
      <PageTitle>Need help today</PageTitle>
      <div role="group" aria-label="Filter by category" className="categories">
        <button className="chip" aria-pressed={category === 'all'} onClick={() => setCategory('all')}>
          <LayoutGrid size={20} aria-hidden="true" />All
        </button>
        {CATEGORY_IDS.map((id) => {
          const Icon = categoryIcons[id];
          return (
            <button key={id} className="chip" aria-pressed={category === id} onClick={() => setCategory(id)}>
              <Icon size={21} aria-hidden="true" />{CATEGORIES[id]}
            </button>
          );
        })}
      </div>
      <div className="flex flex-wrap items-center justify-between gap-x-3 py-2">
        <p aria-live="polite" aria-atomic="true" className="text-ink-muted font-semibold">
          {places.length} {places.length === 1 ? 'place' : 'places'} shown
        </p>
        <button className="text-ink" aria-pressed={openNow} onClick={() => setOpenNow(!openNow)}>
          Open now<span className="toggle" aria-hidden="true" />
        </button>
      </div>
      {!online && fetchedAt && (
        <p className="notice flex items-center gap-2 mb-3">
          <CloudOff aria-hidden="true" size={21} />Saved info from {formatPacificDateTime(fetchedAt)}
        </p>
      )}
      {/* Replace the alphabetical preview in place once. Keep live cards keyed by ID across ticks. */}
      <div className="stack" key={now ? 'live' : 'preview'} aria-busy={!now}>
        {places.length ? places.map(({ resource, status }) => (
          <ResourceCard key={resource.id} resource={resource} status={status} today={today} online={online}
            onReport={(place, trigger) => openReport({ mode: 'resource', resource: place }, trigger)} />
        )) : (
          <div className="panel stack text-center">
            <h2>Nothing matches right now.</h2>
            <button className="btn primary" onClick={() => { setCategory('all'); setOpenNow(false); }}>
              Clear filters
            </button>
            <a className="btn" href="tel:211"><Phone size={20} aria-hidden="true" />Call 211</a>
          </div>
        )}
      </div>
    </>
  );
}
