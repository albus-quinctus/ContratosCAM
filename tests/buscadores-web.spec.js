/**
 * tests/buscadores-web.spec.js
 *
 * Comprueba que el sitio construido publica sitemap.xml, robots.txt y la
 * página de error, y el canonical de cada página.
 *
 * Uso: npm run test:web
 */

import { test, expect } from '@playwright/test';

const URL_SITIO = 'https://albus-quinctus.github.io/ContratosCAM/';
const CANONICAL = 'link[rel="canonical"]';
const PAGINAS = [
  { ruta: '', canonical: URL_SITIO },
  { ruta: 'ranking.html', canonical: `${URL_SITIO}ranking.html` },
  { ruta: 'en/datos.html', canonical: `${URL_SITIO}en/datos.html` },
];
// Páginas que solo redirigen: no se indexan, así que no declaran canonical
const REDIRECCIONES = ['sobre.html', 'en/sobre.html'];

for (const { ruta, canonical } of PAGINAS) {
  test(`/${ruta} declara su canonical`, async ({ request }) => {
    const html = await (await request.get(`/${ruta}`)).text();
    expect(html).toContain(`<link rel="canonical" href="${canonical}" />`);
  });
}

for (const ruta of REDIRECCIONES) {
  test(`/${ruta} no se indexa ni declara canonical`, async ({ request }) => {
    const html = await (await request.get(`/${ruta}`)).text();
    expect(html).toContain('<meta name="robots" content="noindex" />');
    expect(html).not.toContain('rel="canonical"');
  });
}

test('la ficha de organismo no declara canonical', async ({ page }) => {
  await page.goto('/organismo.html');
  await expect(page.locator(CANONICAL)).toHaveCount(0);
});

test('publica sitemap.xml, robots.txt y 404.html', async ({ request }) => {
  const sitemap = await (await request.get('/sitemap.xml')).text();
  expect(sitemap).toContain(`<loc>${URL_SITIO}organismo.html?organismo=`);
  expect(await (await request.get('/robots.txt')).text()).toContain(`Sitemap: ${URL_SITIO}sitemap.xml`);
  expect(sitemap).not.toContain('sobre.html');
  expect((await request.get('/404.html')).ok()).toBe(true);
});
