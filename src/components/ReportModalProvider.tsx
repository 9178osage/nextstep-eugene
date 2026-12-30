'use client';

import { createContext, useContext, useState, type ReactNode } from 'react';
import { ReportModal, type ReportTarget } from './ReportModal';

type ReportRequest = { target: ReportTarget; trigger: HTMLElement };
type ReportContext = { openReport(target: ReportTarget, trigger: HTMLElement): void };

const Context = createContext<ReportContext | null>(null);

export function useReportModal() {
  const value = useContext(Context);
  if (!value) throw new Error('ReportModalProvider is missing.');
  return value;
}

export function ReportModalProvider({ children }: { children: ReactNode }) {
  const [request, setRequest] = useState<ReportRequest | null>(null);
  return (
    <Context.Provider value={{ openReport: (target, trigger) => setRequest({ target, trigger }) }}>
      {children}
      {request && <ReportModal {...request} onClose={() => setRequest(null)} />}
    </Context.Provider>
  );
}
