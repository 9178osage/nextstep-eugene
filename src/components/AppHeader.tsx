'use client';

import { ArrowLeft, AArrowUp, Contrast, Wifi, WifiOff } from 'lucide-react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useEffect, useRef } from 'react';
import { useOnline } from '@/lib/hooks';
import { useAccessibility } from './AccessibilityProvider';
import { Mark } from './icons';

export function AppHeader() {
  const { prefs, setLargeText, setHighContrast } = useAccessibility();
  const online = useOnline();
  const path = usePathname();
  const status = useRef<HTMLSpanElement>(null);
  const Icon = online ? Wifi : WifiOff;

  useEffect(() => {
    // Announce changes only, including when the initial visit was offline.
    const update = () => {
      if (status.current) status.current.textContent = navigator.onLine
        ? "You're back online." : "You're offline. Saved info still works.";
    };
    window.addEventListener('online', update);
    window.addEventListener('offline', update);
    return () => {
      window.removeEventListener('online', update);
      window.removeEventListener('offline', update);
    };
  }, []);

  return (
    <header className="masthead gutter bg-surface pb-3">
      <div className="flex items-center justify-between gap-2 mb-3">
        <div className="flex items-center gap-2">
          <Mark /><span className="brand">NextStep <span className="text-primary">Eugene</span></span>
        </div>
        <span className={online ? 'connection' : 'connection offline'}>
          <Icon size={21} aria-hidden="true" />{online ? 'Online' : 'Offline'}
        </span>
        <span className="sr-only" ref={status} aria-live="polite" />
      </div>
      <div className="grid grid-cols-2 gap-2">
        <button className="preference" aria-label="Large text" aria-pressed={prefs.largeText}
          onClick={() => setLargeText(!prefs.largeText)}>
          <AArrowUp size={23} aria-hidden="true" />Large text
        </button>
        <button className="preference" aria-label="High contrast" aria-pressed={prefs.highContrast}
          onClick={() => setHighContrast(!prefs.highContrast)}>
          <Contrast size={21} aria-hidden="true" />Contrast
        </button>
      </div>
      {path.startsWith('/admin') && <Link href="/"><ArrowLeft size={20} aria-hidden="true" />Back to app</Link>}
    </header>
  );
}
