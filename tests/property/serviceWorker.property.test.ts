// Feature: nextstep-eugene, Property 31: Extract static assets from HTML and flight strings
import { createRequire } from 'node:module';
import fc from 'fast-check';
import { expect, it, vi } from 'vitest';

const origin = 'https://app.example.org';
const load = createRequire(import.meta.url);
vi.stubGlobal('self', {
  location: { href: origin + '/sw.js?v=unit' },
  addEventListener: vi.fn(),
});
const { extractStaticUrls, classifyRequest, routeKeyFor } = load('../../public/sw.js') as {
  extractStaticUrls(html: string): string[];
  classifyRequest(request: Pick<Request, 'method' | 'url' | 'mode'>): string;
  routeKeyFor(url: string): string;
};
vi.unstubAllGlobals();

const name = fc.stringMatching(/^[0-9a-zA-Z_~-]{1,40}$/);
const asset = fc.record({
  folder: fc.constantFrom('chunks', 'css', 'media'),
  stem: name,
  ext: fc.constantFrom('js', 'css', 'woff2', 'svg', 'js.map', 'map'),
  query: fc.constantFrom('', '?v=3', '?v=a&b=c'),
  format: fc.constantFrom('script', 'link', 'flight', 'absolute'),
});

it('deduplicates local assets, restores omitted prefixes and excludes source maps', () => {
  fc.assert(fc.property(fc.array(asset), fc.string(), name, (assets, noise, other) => {
    const html = [
      '<p>' + noise + '</p>',
      '<script src="https://other.example.org/_next/static/chunks/' + other + '.js"></script>',
      '<a href="/elsewhere/static/chunks/' + other + '.js">Also ignored</a>',
      '<link href="/' + other + '.css">',
    ];
    const expected = new Set<string>();
    for (const { folder, stem, ext, query, format } of assets) {
      const path = `static/${folder}/${stem}.${ext}${query}`;
      const full = '/_next/' + path;
      if (!ext.endsWith('map')) expected.add(full);
      switch (format) {
        case 'script': html.push(`<script src="${full}"></script>`); break;
        case 'link': html.push(`<link href='${full.replaceAll('&', '&amp;')}'>`); break;
        case 'flight': html.push(JSON.stringify(JSON.stringify([path]))); break;
        case 'absolute': html.push(`<link href="${origin}${full}">`); break;
      }
    }
    const text = html.join('\n');
    const urls = extractStaticUrls(text + '\n' + text);
    expect(urls).toHaveLength(expected.size);
    expect(new Set(urls)).toEqual(expected);
  }));
});

// Feature: nextstep-eugene, Property 32: Request classification and navigation keys
it('bypasses private routes, other origins and writes while distinguishing shell requests', () => {
  const paths = fc.oneof(
    fc.constantFrom('/', '/info/', '/plan', '/api', '/api/resources', '/admin', '/admin/login',
      '/administrator', '/_next/static/chunks/app.js', '/manifest.json', '/icons/icon-192.svg'),
    name.map((path) => '/' + path),
  );
  const method = fc.constantFrom('GET', 'GET', 'POST', 'PUT', 'HEAD', 'DELETE', 'PATCH');
  const mode = fc.constantFrom('navigate', 'cors', 'no-cors', 'same-origin');
  fc.assert(fc.property(paths, method, mode, fc.boolean(), fc.string(),
    (path, method, mode, external, query) => {
      const url = new URL(path, external ? 'https://elsewhere.example.org' : origin);
      url.searchParams.set('category', query);
      let expected = 'bypass';
      const protectedRoute = ['api', 'admin'].includes(path.split('/')[1]);
      if (!external && method === 'GET' && !protectedRoute) {
        if (mode === 'navigate') expected = 'navigate';
        else if (path.startsWith('/_next/static/')) expected = 'static';
        else if (['/manifest.json', '/icons/icon-192.svg'].includes(path)) expected = 'shell-asset';
      }
      expect(classifyRequest({ method, mode, url: url.href })).toBe(expected);
      expect(routeKeyFor(url.href)).toBe(path === '/info/' ? '/info' : path);
    }), { examples: [
      ['/plan', 'GET', 'navigate', false, 'jobs'],
      ['/_next/static/chunks/app.js', 'GET', 'cors', false, ''],
      ['/_next/static/chunks/app.js', 'GET', 'cors', true, ''],
      ['/manifest.json', 'GET', 'same-origin', false, ''],
      ['/icons/icon-192.svg', 'GET', 'no-cors', false, ''],
      ['/plan', 'POST', 'navigate', false, ''],
    ] });
});

it('does not store router flight requests or handle API and admin navigations', () => {
  for (const path of ['/api/reports', '/admin', '/admin/edit']) {
    expect(classifyRequest({ method: 'GET', mode: 'navigate', url: origin + path })).toBe('bypass');
  }
  for (const path of ['/plan', '/info', '/_next/static/chunks/file.js']) {
    expect(classifyRequest({ method: 'GET', mode: 'cors', url: origin + path + '?_rsc=a' }))
      .toBe('bypass');
  }
  expect(routeKeyFor('/?category=food')).toBe('/');
  expect(routeKeyFor('/plan///?category=health')).toBe('/plan');
});
