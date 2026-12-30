'use client';

import { Phone } from 'lucide-react';
import { usePathname } from 'next/navigation';

const numbers = [
  ['911', 'Emergency', 'Call 911 Emergency'],
  ['988', 'Crisis line', 'Call 988 Crisis line, Suicide and Crisis Lifeline'],
  ['211', 'Local help', 'Call 211 Local help'],
];

export function EmergencyBar() {
  const path = usePathname();
  if (path.startsWith('/admin')) return null;
  return (
    <section className="emergency" aria-label="Quick calls">
      {numbers.map(([number, title, label]) => (
        <a key={number} href={`tel:${number}`} aria-label={label}>
          <strong className={number === '911' ? 'text-[var(--danger)]' : 'text-primary'}>
            <Phone size={19} strokeWidth={2.5} aria-hidden="true" />{number}
          </strong>{' '}
          {title}
        </a>
      ))}
    </section>
  );
}
