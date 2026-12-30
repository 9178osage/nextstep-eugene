import {
  BedDouble, Briefcase, Bus, CircleCheck, Clock3, ClockAlert, IdCard, PhoneCall,
  ShowerHead, Stethoscope, Sun, Utensils, type LucideIcon,
} from 'lucide-react';
import type { CategoryId, LiveStatusKind } from '@/lib/types';

export const categoryIcons: Record<CategoryId, LucideIcon> = {
  shelter: BedDouble, food: Utensils, hygiene: ShowerHead, health: Stethoscope,
  day_center: Sun, id_documents: IdCard, transit: Bus, jobs: Briefcase,
};
export const statusIcons: Record<LiveStatusKind, LucideIcon> = {
  open: CircleCheck, closing_soon: ClockAlert, closed: Clock3,
  always_open: CircleCheck, call_ahead: PhoneCall,
};

export function Mark() {
  return (
    <svg aria-hidden="true" viewBox="0 0 48 48" width="40" height="40">
      <rect width="48" height="48" rx="14" fill="var(--primary)" />
      <circle cx="32" cy="13" r="5.3" fill="var(--on-primary)" />
      <path d="M5 27 17 13l10 12 6-5 10 8-10-3-7 6-9-11-6 7z" fill="var(--on-primary)" />
      <path d="M6 40c4-8 20-5 13-14 16 8-4 9-1 14z" fill="var(--on-primary)" />
    </svg>
  );
}

/** A small Willamette Valley skyline. */
export function PageTitle({ children }: { children: string }) {
  return (
    <div className="page-title">
      <h1>{children}</h1>
      <svg className="landscape" aria-hidden="true" viewBox="0 0 144 48">
        <circle cx="88" cy="19" r="14" fill="#FBBF24" />
        <path fill="#B7D4FB" d="M5 39Q25 28 32 28L57 9Q61 6 65 10L92 32Q100 21 118 21L140 39Z" />
        <path fill="#FFF" d="m43 20 14-11q4-3 8 1l11 9-10-4-4 4-6-5z" />
        <path fill="#608EE1" d="M13 40Q39 13 66 29T135 41Z" />
        <path fill="#2854A9" d="M37 43Q60 41 83 31T142 44Z" />
        <path fill="#F8FAFC" d="M66 44c-9-5 18-6 6-12 24 5-1 7 13 12Z" />
        {[ [23, 18, .8], [35, 26, .5], [117, 4, 1.2], [130, 18, .85] ].map(([x, y, scale]) =>
          <path key={x} transform={`translate(${x} ${y}) scale(${scale})`}
            fill="#163D83" d="M0 0-7 14h4l-7 10h5l-7 8h24l-7-8h5L3 14h4Z" />)}
      </svg>
    </div>
  );
}
