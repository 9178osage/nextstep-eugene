'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { HeartHandshake, Info, ListChecks } from 'lucide-react';

const tabs = [
  { href: '/', title: 'Get Help', icon: HeartHandshake },
  { href: '/plan', title: 'My Plan', icon: ListChecks },
  { href: '/info', title: 'Info', icon: Info },
];

export function BottomNav() {
  const path = usePathname();
  if (path.startsWith('/admin')) return null;
  return (
    <nav aria-label="Main" className="tabs grid grid-cols-3">
      {tabs.map(({ href, title, icon: Icon }) => (
        <Link href={href} key={href} aria-current={path === href ? 'page' : undefined}>
          <Icon aria-hidden="true" size={25} strokeWidth={path === href ? 2.45 : 2} />
          {title}
        </Link>
      ))}
    </nav>
  );
}
