'use client';

import { useState } from 'react';
import { RotateCcw } from 'lucide-react';
import { defaultExpandedPhaseId, reset, roadmap, setStep, usePlanProgress } from '@/lib/planProgress';
import { RoadmapPhaseCard } from './RoadmapPhaseCard';
import { PageTitle } from './icons';
import { ConfirmDialog } from './ConfirmDialog';

const total = roadmap.phases.reduce((n, phase) => n + phase.steps.length, 0);

export function PlanView() {
  const { done, saveFailed } = usePlanProgress();
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});
  const [confirm, setConfirm] = useState(false);
  const first = defaultExpandedPhaseId(roadmap, done);
  return (
    <>
      <PageTitle>Your rebuild plan</PageTitle>
      <div className="stack">
        <div className="notice" aria-live="polite">
          <strong>{done.size} of {total} steps done</strong>
          {done.size === total && <p>You finished every step. Great work!</p>}
        </div>
        {saveFailed && (
          <div role="alert" className="error">
            <p>We couldn&apos;t save your progress on this phone.</p>
            <p>Check your phone storage and try again.</p>
          </div>
        )}
        {roadmap.phases.map((phase, i) => {
          const open = expanded[phase.id] ?? first === phase.id;
          return (
            <RoadmapPhaseCard key={phase.id} phase={phase} number={i + 1} done={done} expanded={open}
              onToggleStep={setStep}
              onToggleExpanded={() => setExpanded({ ...expanded, [phase.id]: !open })} />
          );
        })}
        <button className="btn" onClick={() => setConfirm(true)}>
          <RotateCcw size={20} aria-hidden="true" />Start over
        </button>
      </div>
      <ConfirmDialog open={confirm} title="Start over?" confirmLabel="Yes, start over"
        body={<p>This will uncheck all your steps on this phone.</p>}
        onCancel={() => setConfirm(false)}
        onConfirm={() => { reset(); setExpanded({}); setConfirm(false); }} />
    </>
  );
}
