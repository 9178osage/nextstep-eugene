import type { Metadata, Viewport } from 'next';
import type { ReactNode } from 'react';
import { AccessibilityProvider } from '@/components/AccessibilityProvider';
import { AppHeader } from '@/components/AppHeader';
import { BottomNav } from '@/components/BottomNav';
import { EmergencyBar } from '@/components/EmergencyBar';
import { PwaProvider } from '@/components/PwaProvider';
import { ReportModalProvider } from '@/components/ReportModalProvider';
import './globals.css';

export const metadata: Metadata = {
  title: { default: 'NextStep Eugene', template: '%s · NextStep Eugene' },
  description: 'Find food, shelter, health care and more in Eugene and Springfield. Make your own plan, one step at a time.',
  manifest: '/manifest.json',
  icons: { icon: '/icons/icon-192.svg', apple: '/icons/apple-touch-icon.png' },
  appleWebApp: { capable: true, title: 'NextStep', statusBarStyle: 'default' },
};

export const viewport: Viewport = {
  width: 'device-width', initialScale: 1, viewportFit: 'cover', themeColor: '#1D4ED8',
};

const applyPreferences = `(function(){try{
  var p=JSON.parse(localStorage.getItem('nse:prefs')||'{}'),d=document.documentElement;
  if(p.largeText===true)d.setAttribute('data-text','large');
  if(p.highContrast===true)d.setAttribute('data-contrast','high');
}catch(e){}})();`;

export default function RootLayout({ children }: Readonly<{ children: ReactNode }>) {
  return (
    <html lang="en" suppressHydrationWarning>
      <head><script dangerouslySetInnerHTML={{ __html: applyPreferences }} /></head>
      <body>
        <a className="skip" href="#main">Skip to main content</a>
        <AccessibilityProvider>
          <PwaProvider />
          <ReportModalProvider>
            <div className="shell">
              <AppHeader />
              <EmergencyBar />
              <main id="main" tabIndex={-1}>{children}</main>
              <BottomNav />
            </div>
          </ReportModalProvider>
        </AccessibilityProvider>
      </body>
    </html>
  );
}
