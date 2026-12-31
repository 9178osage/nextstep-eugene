import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { expect, it, vi } from 'vitest';

it('waits for a successful navigation to finish saving before reporting offline readiness', async () => {
  const origin = 'https://app.example.org';
  const handlers: Record<string, (event: unknown) => void> = {};
  let release!: () => void;
  const opening = new Promise<void>((resolve) => { release = resolve; });
  const cache = new Map<string, Response>();
  const open = vi.fn(async () => {
    await opening;
    return {
      put: (path: string, value: Response) => cache.set(path, value),
      addAll: (requests: Request[]) => {
        for (const request of requests) cache.set(new URL(request.url).pathname, new Response(''));
      },
    };
  });
  const fetch = vi.fn(async () => new Response('<script src="/_next/static/app.js"></script>'));
  runInNewContext(readFileSync('public/sw.js', 'utf8'), {
    URL, Request, Response, setTimeout, clearTimeout, fetch,
    self: {
      location: { href: origin + '/sw.js?v=test' },
      addEventListener: (name: string, handler: (event: unknown) => void) => { handlers[name] = handler; },
    },
    caches: {
      open,
      has: async () => cache.size > 0,
      match: async (path: string) => cache.get(path)?.clone(),
    },
  });

  const port = { postMessage: vi.fn(), close: vi.fn() };
  function check() {
    let result!: Promise<void>;
    handlers.message({
      data: { type: 'CHECK_OFFLINE', online: true }, ports: [port],
      waitUntil: (pending: Promise<void>) => { result = pending; },
    });
    return result;
  }

  // A status check by itself must not repopulate intentionally cleared storage.
  await check();
  expect(port.postMessage).toHaveBeenCalledExactlyOnceWith(false);
  expect(open).not.toHaveBeenCalled();
  expect(fetch).not.toHaveBeenCalled();
  port.postMessage.mockClear();
  port.close.mockClear();

  let navigation!: Promise<Response>;
  let saving!: Promise<void>;
  handlers.fetch({
    request: { method: 'GET', mode: 'navigate', url: origin + '/info' },
    respondWith: (result: Promise<Response>) => { navigation = result; },
    waitUntil: (result: Promise<void>) => { saving = result; },
  });
  expect((await navigation).ok).toBe(true);
  expect(open).toHaveBeenCalledWith('nse-pages-test');
  const checking = check();
  await new Promise((resolve) => setTimeout(resolve, 0));
  expect(port.close).not.toHaveBeenCalled();
  release();
  await Promise.all([saving, checking]);
  expect(port.postMessage).toHaveBeenCalledExactlyOnceWith(true);
  expect(port.close).toHaveBeenCalledOnce();
});
