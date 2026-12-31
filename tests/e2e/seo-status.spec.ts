import { expect, test } from '@playwright/test';

test.describe('HTTP status', () => {
  test('unknown paths are 404', async ({ request }) => {
    const missing = await request.get('/nonexistent-page-xyz');
    expect(missing.status()).toBe(404);
    const missingGuide = await request.get('/guides/does-not-exist.html');
    expect(missingGuide.status()).toBe(404);
  });

  test('SPA routes are 200', async ({ request }) => {
    for (const path of ['/', '/drill', '/stats', '/tutorials', '/playground', '/settings']) {
      const response = await request.get(path);
      expect(response.status(), path).toBe(200);
    }
    const withQuery = await request.get('/drill?drill=FLASH_PAIRS&lesson=5');
    expect(withQuery.status()).toBe(200);
  });

  test('onboarding.html redirects to intro.html', async ({ request }) => {
    const response = await request.get('/onboarding.html', { maxRedirects: 0 });
    expect(response.status()).toBe(301);
    expect(response.headers()['location']).toBe('/intro.html');
  });

  test('app shells are not indexed as homepage copies', async ({ request }) => {
    for (const path of ['/drill', '/stats', '/playground', '/settings']) {
      const source = await (await request.get(path)).text();
      const description = source.match(/name="description" content="([^"]+)"/)?.[1];
      const title = source.match(/<title>([^<]+)<\/title>/)?.[1];
      expect(source).toContain('noindex');
      expect(source).toContain(`rel="canonical" href="https://blindfoldcubing.com${path}"`);
      expect(description).toBeTruthy();
      expect(description).not.toContain('10 free illustrated lessons');
      expect(source).toContain(`name="twitter:url" content="https://blindfoldcubing.com${path}"`);
      expect(source).not.toContain('"@type": "WebSite"');
      for (const prefix of ['og', 'twitter']) {
        expect(source).toContain(`"${prefix}:title" content="${title}"`);
        expect(source).toContain(`"${prefix}:description" content="${description}"`);
      }
    }
    const drill = await request.get('/drill');
    const html = await drill.text();
    expect(html).toContain('noindex');
    expect(html).toContain('name="twitter:url" content="https://blindfoldcubing.com/drill"');
    expect(html).toContain('property="og:title" content="Drills — Blindfold Cubing Training"');
    expect(html).not.toContain('"@type": "WebSite"');
    expect(html).toContain('<title>Drills — Blindfold Cubing Training</title>');
    const tutorials = await request.get('/tutorials');
    const tutorialsHtml = await tutorials.text();
    expect(tutorialsHtml).toMatch(/Tutorials &amp; Guides|Tutorials & Guides/);
    expect(tutorialsHtml).not.toContain('cdn.tailwindcss.com');
  });

  test('HEAD matches GET for routed paths', async ({ request }) => {
    const paths = ['/', '/onboarding.html', '/tutorials', '/ga-init.js', '/favicon.ico', '/about.html'];
    for (const path of paths) {
      const get = await request.get(path, { maxRedirects: 0 });
      const head = await request.head(path, { maxRedirects: 0 });
      expect(head.status(), `HEAD ${path}`).toBe(get.status());
    }
  });

  test('about page is served', async ({ request }) => {
    const response = await request.get('/about.html');
    expect(response.status()).toBe(200);
    expect(await response.text()).toContain('hello@blindfoldcubing.com');
  });
});

test('search metadata follows canonical pages before JavaScript loads', async ({ request }) => {
  const origin = 'https://blindfoldcubing.com';
  const sitemap = await (await request.get('/sitemap.xml')).text();
  const urls = [...sitemap.matchAll(/<loc>([^<]+)<\/loc>/g)].map(match => match[1]);
  const cards = new Set<string>();
  for (const url of urls) {
    const path = new URL(url).pathname;
    if (!/^\/(?:guides\/|practice\/|intro\.html|lettering-system\.html|tutorials|$)/.test(path)) continue;
    const response = await request.get(path);
    expect(response.status(), path).toBe(200);
    const source = await response.text();
    expect(source).toContain(`rel="canonical" href="${url}"`);
    const card = source.match(/property="og:image" content="([^"]+)"/)?.[1];
    if (card?.startsWith(origin + '/media/share/')) {
      expect(source).toContain(`name="twitter:image" content="${card}"`);
      const image = await request.get(new URL(card).pathname);
      expect(image.status(), card).toBe(200);
      const png = await image.body();
      expect(image.headers()['content-type']).toContain('image/png');
      expect([png.readUInt32BE(16), png.readUInt32BE(20)]).toEqual([1200, 630]);
      cards.add(card);
    }
    const schemas = [...source.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)]
      .map(match => JSON.parse(match[1]));
    const website = schemas.find(schema => schema['@type'] === 'WebSite');
    if (path === '/') {
      expect(website.url).toBe(origin + '/');
      continue;
    }
    expect(website).toBeUndefined();
    if (path === '/tutorials') continue;
    const trail = schemas.find(schema => schema['@type'] === 'BreadcrumbList');
    expect(trail.itemListElement.map((item: { item: string }) => item.item), path)
      .toEqual([origin + '/', origin + '/tutorials', url]);
  }
  expect(cards.size).toBe(9);
});
