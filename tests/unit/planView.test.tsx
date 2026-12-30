import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { PlanView } from '@/components/PlanView';
import { reset, roadmap } from '@/lib/planProgress';
import { KEYS } from '@/lib/storage';
import { supportDialogs } from '../helpers/publicUi';

vi.mock('next/link', () => ({ default: 'a' }));
supportDialogs();
beforeEach(() => reset());
afterEach(() => {
  vi.restoreAllMocks();
  localStorage.removeItem(KEYS.progress);
});

it('expands the first unfinished phase and connects all 12 steps to their categories', () => {
  render(<PlanView />);
  const first = screen.getByRole('button', { expanded: true });
  expect(first).toHaveAttribute('aria-controls', roadmap.phases[0].id);
  expect(screen.getAllByRole('checkbox')).toHaveLength(4);
  fireEvent.click(first);
  expect(screen.queryByRole('checkbox')).not.toBeInTheDocument();
  for (const phase of screen.getAllByRole('button', { expanded: false })) fireEvent.click(phase);
  const links = screen.getAllByRole('link', { name: 'Find help for this step' });
  const steps = roadmap.phases.flatMap((phase) => phase.steps);
  expect(links.map((link) => link.getAttribute('href')))
    .toEqual(steps.map((step) => `/?category=${step.category}`));
  expect(screen.getAllByText('What to bring').length).toBeGreaterThan(0);
});

it('saves changes, completes the plan, and only clears progress on confirmation', () => {
  render(<PlanView />);
  const first = screen.getAllByRole('checkbox')[0];
  fireEvent.click(first);
  expect(screen.getByText('1 of 12 steps done')).toBeVisible();
  expect(screen.getAllByRole('progressbar')[0]).toHaveAttribute('value', '1');
  expect(JSON.parse(localStorage.getItem(KEYS.progress)!).done).toEqual([roadmap.phases[0].steps[0].id]);
  fireEvent.click(first);
  expect(JSON.parse(localStorage.getItem(KEYS.progress)!).done).toEqual([]);
  for (const phase of roadmap.phases) {
    for (const step of phase.steps) fireEvent.click(screen.getByRole('checkbox', { name: step.title }));
  }
  expect(screen.getByText('You finished every step. Great work!')).toBeVisible();
  expect(screen.queryByRole('button', { expanded: true })).not.toBeInTheDocument();
  const restart = screen.getByRole('button', { name: 'Start over' });
  fireEvent.click(restart);
  fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
  expect(screen.getByText('12 of 12 steps done')).toBeVisible();
  fireEvent.click(restart);
  fireEvent.click(screen.getByRole('button', { name: 'Yes, start over' }));
  expect(screen.getByText('0 of 12 steps done')).toBeVisible();
  expect(JSON.parse(localStorage.getItem(KEYS.progress)!).done).toEqual([]);
});

it('keeps a checked step visible while storage is blocked and retries on the next edit', () => {
  vi.spyOn(Storage.prototype, 'setItem').mockImplementationOnce(() => { throw new Error('Quota'); });
  render(<PlanView />);
  const [first, second] = screen.getAllByRole('checkbox');
  fireEvent.click(first);
  expect(first).toBeChecked();
  expect(screen.getByRole('alert')).toHaveTextContent("We couldn't save your progress on this phone.");
  fireEvent.click(second);
  expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  expect(JSON.parse(localStorage.getItem(KEYS.progress)!).done).toHaveLength(2);
});
