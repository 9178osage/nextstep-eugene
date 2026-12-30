import Link from 'next/link';
import { ArrowRight, ChevronDown, ChevronUp, Check } from 'lucide-react';
import type { RoadmapPhase } from '@/lib/types';

interface Props {
  phase: RoadmapPhase;
  number: number;
  done: ReadonlySet<string>;
  expanded: boolean;
  onToggleExpanded(): void;
  onToggleStep(id: string, checked: boolean): void;
}

export function RoadmapPhaseCard({ phase, number, done, expanded, onToggleExpanded, onToggleStep }: Props) {
  const count = phase.steps.filter((step) => done.has(step.id)).length;
  const total = phase.steps.length;
  const Icon = expanded ? ChevronUp : ChevronDown;
  return (
    <section className="panel">
      <h2>
        <button className="flex w-full text-left gap-3 text-ink" onClick={onToggleExpanded}
          aria-expanded={expanded} aria-controls={phase.id}>
          <span className="icon-tile rounded-full">{count === total ? <Check aria-hidden="true" /> : number}</span>
          <span className="flex-1">
            {phase.title}
            <span className="block text-base font-medium text-ink-muted mt-1">{count} of {total} done</span>
          </span>
          <Icon className="text-primary" aria-hidden="true" />
        </button>
      </h2>
      <progress className="mt-3" value={count} max={total} aria-label={phase.title} />
      <div hidden={!expanded} id={phase.id}>
        <p className="text-ink-muted my-3">{phase.summary}</p>
        <ol>
          {phase.steps.map((step) => (
            <li key={step.id} className="border-t border-line pt-2 pb-1">
              <label className="check-row font-bold">
                <input type="checkbox" checked={done.has(step.id)}
                  onChange={(e) => onToggleStep(step.id, e.target.checked)} />
                {step.title}
              </label>
              <p className="text-ink-muted">{step.description}</p>
              {step.whatToBring && (
                <div className="mt-3 notice">
                  <strong>What to bring</strong>
                  <ul className="list-disc pl-5">
                    {step.whatToBring.map((item) => <li key={item}>{item}</li>)}
                  </ul>
                </div>
              )}
              <Link className="mt-1" href={`/?category=${step.category}`}>
                Find help for this step <ArrowRight aria-hidden="true" size={20} />
              </Link>
            </li>
          ))}
        </ol>
      </div>
    </section>
  );
}
