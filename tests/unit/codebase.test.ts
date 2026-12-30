import { existsSync, readdirSync, readFileSync } from 'node:fs';
import ts from 'typescript';
import { expect, it } from 'vitest';

const read = (path: string) => readFileSync(path, 'utf8');
const printer = ts.createPrinter({ removeComments: true });

// Ignore comments in code without confusing URL strings with line comments.
function sourceText(path: string): string {
  const text = read(path);
  if (path.endsWith('.json')) return JSON.stringify(JSON.parse(text));
  if (path.endsWith('.css')) return text.replace(/\/\*[\s\S]*?\*\//g, '');
  return printer.printFile(ts.createSourceFile(path, text, ts.ScriptTarget.Latest));
}

const sources = readdirSync('src', { recursive: true, encoding: 'utf8' })
  .filter((path) => /\.(?:[cm]?[jt]sx?|json|css)$/.test(path))
  .map((path) => path.replaceAll('\\', '/'))
  .map((path) => ({ path, text: sourceText('src/' + path) }));

it('keeps app copy respectful and public views free of password fields', () => {
  for (const { path, text } of sources) {
    expect(text, path).not.toMatch(/\b(?:homeless|homelessness|vagrants?|transients?|poor|bums?|indigent)\b/i);
    if (!path.includes('/admin/')) {
      expect(text, path).not.toMatch(/<input\b[^>]*\btype\s*=\s*\{?\s*["']password["']/i);
    }
  }
});

it('uses system fonts, full-size text, inline graphics and individual icons', () => {
  for (const { path, text } of sources) {
    expect(text, path).not.toMatch(/\btext-(?:sm|xs)\b/);
    expect(text, path).not.toMatch(/<img\b|["']next\/(?:image|font)\b/i);
    expect(text, path).not.toMatch(/@font-face\b|fonts\.(?:googleapis|gstatic)\.com|use\.typekit\.net/i);
    expect(text, path).not.toMatch(/\b(?:require|import)\s*\(\s*['"]lucide-react['"]/);
    for (const [, bindings] of text.matchAll(/\bimport\s+([^;]+?)\s+from\s+['"]lucide-react['"]/g)) {
      expect(bindings, path).toMatch(/^(?:type\s+)?\{[^}]+\}$/);
      expect(bindings, path).not.toMatch(/\bicons\b/);
    }
  }
});

it('does not request device permissions or load third-party scripts', () => {
  for (const { path, text } of sources) {
    if (path.endsWith('.json')) continue;
    expect(text, path).not.toMatch(/\b(?:getCurrentPosition|watchPosition|getUserMedia|requestPermission)\s*\(/);
    expect(text, path).not.toMatch(/(?:<script\b[^>]*\bsrc|\.src)\s*=\s*\{?\s*["'`](?:https?:)?\/\//i);
    expect(text, path).not.toMatch(/\b(?:googletagmanager\.com|google-analytics\.com|doubleclick\.net|connect\.facebook\.net|cdn\.segment\.com)\b/i);
    expect(text, path).not.toMatch(/['"](?:@vercel\/(?:analytics|speed-insights)|@next\/third-parties)\b/);
  }
});

it('includes the app, data, worker, database and build files', () => {
  const required = [
    'README.md', 'package.json', 'tsconfig.json', 'next.config.ts', 'postcss.config.mjs', 'eslint.config.mjs',
    'vitest.config.mts', 'playwright.config.ts', '.env.example',
    'public/manifest.json', 'public/sw.js', 'supabase/schema.sql',
    'scripts/generate-icons.mjs', 'scripts/seed-supabase.ts', 'scripts/check-secrets.mjs',
    'src/data/resources.json', 'src/data/roadmap.json',
    'src/app/layout.tsx', 'src/app/globals.css', 'src/app/page.tsx', 'src/app/plan/page.tsx',
    'src/app/info/page.tsx', 'src/app/admin/page.tsx', 'src/app/api/resources/route.ts',
    'src/app/api/reports/route.ts',
    ...['icon-192.svg', 'icon-512.svg', 'icon-192.png', 'icon-512.png', 'icon-maskable-512.png',
      'apple-touch-icon.png'].map((name) => `public/icons/${name}`),
    ...['AppHeader', 'BottomNav', 'EmergencyBar', 'ResourceCard', 'ReportModal', 'RoadmapPhaseCard',
      'AccessibilityProvider', 'PwaProvider', 'ReportModalProvider', 'ConfirmDialog', 'GetHelpView',
      'PlanView', 'InfoView', 'icons', 'admin/AdminApp', 'admin/AdminLogin', 'admin/ResourceList',
      'admin/ResourceForm', 'admin/HoursEditor', 'admin/ReportsInbox'].map((name) => `src/components/${name}.tsx`),
    ...['types', 'hoursEngine', 'dataService', 'offlineQueue', 'config', 'vocab', 'storage', 'validation',
      'rowMapping', 'format', 'resourceList', 'localStore', 'planProgress', 'hooks', 'supabaseRest',
      'adminClient', 'server/adminAuth', 'server/supabaseAdmin', 'server/http'].map((name) => `src/lib/${name}.ts`),
  ];
  expect(required.filter((name) => !existsSync(name))).toEqual([]);
  const example = read('.env.example');
  for (const key of ['NEXT_PUBLIC_SUPABASE_URL', 'NEXT_PUBLIC_SUPABASE_ANON_KEY',
    'SUPABASE_SECRET_KEY', 'ADMIN_PASSCODE']) {
    expect(example).toMatch(new RegExp(`^\\s*${key}\\s*=`, 'm'));
  }
});

// WCAG relative luminance on the actual CSS custom properties, not a copy of the palette.
function luminance(hex: string): number {
  expect(hex).toMatch(/^#[\da-f]{6}$/i);
  const [r, g, b] = [1, 3, 5].map((start) => {
    const value = parseInt(hex.slice(start, start + 2), 16) / 255;
    return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

it.each([['default', 4.5], ['high', 7]] as const)('checks %s theme text contrast', (mode, minimum) => {
  const css = sourceText('src/app/globals.css');
  const base = css.match(/:root\s*\{([^}]+)\}/)?.[1];
  const high = css.match(/\[data-contrast=["']?high["']?\]\s*\{([^}]+)\}/)?.[1];
  expect(base).toBeDefined();
  expect(high).toBeDefined();
  const style = document.createElement('div').style;
  style.cssText = mode === 'high' ? `${base};${high}` : base!;
  const get = (key: string) => luminance(style.getPropertyValue('--' + key).trim());

  const pairs = {
    bg: ['ink', 'ink-muted', 'neutral', 'primary', 'danger'],
    surface: ['ink', 'ink-muted', 'neutral', 'primary', 'danger', 'open', 'soon'],
    tint: ['ink-muted', 'primary'],
    primary: ['on-primary'],
  };
  for (const [background, foregrounds] of Object.entries(pairs)) {
    for (const foreground of foregrounds) {
      const a = get(foreground);
      const b = get(background);
      const ratio = (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
      expect(ratio, `${foreground} on ${background}`).toBeGreaterThanOrEqual(minimum);
    }
  }
});
