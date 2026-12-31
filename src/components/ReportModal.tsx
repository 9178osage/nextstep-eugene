'use client';

import { useEffect, useRef, useState } from 'react';
import { ArrowLeft, ChevronRight, Send, X } from 'lucide-react';
import { APP_MODE, LIMITS } from '@/lib/config';
import { queue, waitingForReportQuota } from '@/lib/offlineQueue';
import { CATEGORIES, CATEGORY_IDS, REPORT_KIND_OPTIONS } from '@/lib/vocab';
import type { Resource } from '@/lib/types';

export type ReportTarget = { mode: 'resource'; resource: Resource } | { mode: 'new_place' };
type Stage = 'choose' | 'details' | 'sending' | 'done';
type TextField = 'placeName' | 'placeAddress' | 'placeDetails' | 'placeHours' | 'note';

const textLabels = {
  placeName: 'Place name', placeAddress: 'Place address (optional)', placeDetails: 'What do they offer? (optional)',
  placeHours: 'Hours (optional)', note: 'Note (optional)',
};

export function ReportModal({ target, trigger, onClose }: {
  target: ReportTarget;
  trigger: HTMLElement;
  onClose(): void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const [stage, setStage] = useState<Stage>('choose');
  const [kind, setKind] = useState('');
  const [fields, setFields] = useState({
    placeName: '', placeCategory: '', placeAddress: '', placeDetails: '', placeHours: '', note: '',
  });
  const [attempted, setAttempted] = useState(false);
  const [message, setMessage] = useState('');
  const isNew = target.mode === 'new_place';
  const missingName = attempted && !fields.placeName.trim();
  const missingCategory = attempted && !fields.placeCategory;
  const busy = stage === 'sending';

  useEffect(() => {
    const dialog = ref.current!;
    if (!dialog.open) dialog.showModal();
    if (stage !== 'sending') heading.current?.focus();
  }, [stage]);

  function close() {
    ref.current?.close();
    onClose();
    trigger.focus({ preventScroll: true });
  }

  function next() {
    setAttempted(true);
    if (fields.placeName.trim() && fields.placeCategory) setStage('details');
  }

  async function send() {
    const draft = target.mode === 'new_place'
      ? { ...fields, kind: 'new_place' }
      : { kind, note: fields.note, resourceId: target.resource.id };
    const result = queue.enqueue(draft);
    if (!result.ok) {
      setMessage(result.reason === 'full'
        ? 'You have many saved reports. Connect to the internet to send them first.'
        : 'Check your answers and try again.');
      return;
    }
    setStage('sending');
    const { delivered, dropped } = await queue.flush();
    if (dropped.includes(result.report.id)) {
      setMessage("We couldn't send that. Check your answers and try again.");
      setStage('details');
      return;
    }
    if (delivered.includes(result.report.id)) {
      setMessage('Thanks! We got it.');
    } else if (!result.persisted) {
      setMessage("We couldn't save your report. Keep this page open and try Send now in Info.");
    } else if (APP_MODE === 'local') {
      setMessage('Your report is waiting. Free up space on this phone, then try Send now in Info.');
    } else if (waitingForReportQuota()) {
      setMessage("Saved on this phone. We're busy. Keep this page open. We'll try again in a minute.");
    } else {
      setMessage("Saved on this phone. We'll send it when you're back online.");
    }
    setStage('done');
  }

  function textField(key: TextField) {
    const limit = key === 'placeName' ? LIMITS.placeName : LIMITS.reportText;
    const error = key === 'placeName' && missingName;
    const Tag = key === 'note' || key === 'placeDetails' ? 'textarea' : 'input';
    return (
      <div key={key}>
        <label htmlFor={key} className="block mb-1 font-semibold">{textLabels[key]}</label>
        <Tag id={key} maxLength={limit} value={fields[key]} disabled={busy} autoComplete="off"
          aria-invalid={error} aria-describedby={key + '-hint'}
          onChange={(e) => setFields({ ...fields, [key]: e.target.value })} />
        <div id={key + '-hint'}>
          {error && <p className="error" role="alert">Please add the place name.</p>}
          <p className="text-right text-neutral">{limit - fields[key].length} characters left</p>
        </div>
      </div>
    );
  }

  return (
    <dialog ref={ref} role="dialog" aria-modal="true" aria-labelledby="report-title"
      onCancel={(e) => { e.preventDefault(); close(); }}>
      <form className="stack" onSubmit={(event) => {
        event.preventDefault();
        if (stage === 'choose' && isNew) next();
        if (stage === 'details') void send();
      }}>
        <div className="flex items-center justify-between gap-2">
          <h2 id="report-title" ref={heading} tabIndex={-1}>
            {stage === 'done' ? message : isNew ? 'Suggest a place' : 'Report a problem'}
          </h2>
          <button type="button" onClick={close} aria-label="Close"><X aria-hidden="true" /></button>
        </div>
        <p className="text-ink-muted">{APP_MODE === 'local'
          ? 'Reports stay in this browser. They are not sent to staff.'
          : 'The team that updates this list can read your report.'}</p>
        {stage === 'done' ? (
          <button type="button" className="btn primary" onClick={close}>Done</button>
        ) : (
          <>
            <p className="text-ink-muted">
              Step {stage === 'choose' ? 1 : 2} of 2
              {target.mode === 'resource' && <> · {target.resource.name}</>}
            </p>
            {stage === 'choose' && (isNew ? (
              <>
                {textField('placeName')}
                <label className="field">Category
                  <select value={fields.placeCategory} aria-invalid={missingCategory}
                    aria-describedby={missingCategory ? 'category-error' : undefined}
                    onChange={(e) => setFields({ ...fields, placeCategory: e.target.value })}>
                    <option value="">Pick one</option>
                    {CATEGORY_IDS.map((id) => <option key={id} value={id}>{CATEGORIES[id]}</option>)}
                  </select>
                </label>
                {missingCategory && <p id="category-error" className="error" role="alert">Please pick one.</p>}
                <button type="submit" className="btn primary">Next <ChevronRight aria-hidden="true" /></button>
              </>
            ) : REPORT_KIND_OPTIONS.map((item) => (
              <button type="button" className="btn justify-between" key={item.kind}
                onClick={() => { setKind(item.kind); setStage('details'); }}>
                {item.label}<ChevronRight aria-hidden="true" />
              </button>
            )))}
            {(stage === 'details' || busy) && (
              <>
                {!isNew && <strong>{REPORT_KIND_OPTIONS.find((item) => item.kind === kind)?.label}</strong>}
                <p className="notice">Please don&apos;t add your name or personal info.</p>
                {isNew ? (['placeAddress', 'placeDetails', 'placeHours'] as const).map(textField)
                  : textField('note')}
                {message && <p role="alert" className="error">{message}</p>}
                <div className="actions">
                  <button type="button" className="btn" disabled={busy}
                    onClick={() => { setStage('choose'); setMessage(''); }}>
                    <ArrowLeft aria-hidden="true" size={20} />Back
                  </button>
                  <button type="submit" className="btn primary" disabled={busy}>
                    <Send aria-hidden="true" size={20} />{busy ? 'Sending…' : 'Send'}
                  </button>
                </div>
              </>
            )}
          </>
        )}
      </form>
    </dialog>
  );
}
