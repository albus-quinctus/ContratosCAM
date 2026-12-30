/**
 * tests/menu-web.spec.js
 *
 * Comprueba que todas las páginas, en cada idioma, llevan el mismo menú de tres
 * pestañas, también en móvil, y que la antigua sobre.html redirige a
 * datos.html conservando el ancla. Se ejecuta sobre el build (_site/).
 *
 * Uso: npm run test:web
 */

import { test, expect } from '@playwright/test';
import { ARCHIVOS_CHART, leerTraducciones } from './utilidades.js';

const IDIOMAS = [
  { codigo: 'es', ruta: '' },
  { codigo: 'en', ruta: 'en/' },
];
// Pestañas del menú, en orden: su página y la clave de su texto en locales
const PESTANAS = [
  { pagina: 'index.html', clave: 'contratos' },
  { pagina: 'ranking.html', clave: 'ranking' },
  { pagina: 'datos.html', clave: 'datos' },
];
// Páginas con menú y la pestaña que marcan como actual (la ficha, ninguna)
const PAGINAS = [
  { pagina: '', actual: 'contratos' },
  { pagina: 'ranking.html', actual: 'ranking' },
  { pagina: 'organismo.html', actual: null },
  { pagina: 'datos.html', actual: 'datos' },
];
const ENLACES_PESTANAS = '.header-nav .nav-link:not(.nav-link--github)';
// La de error va sin scripts y solo en español (ver src/web/404.html)
const PAGINA_ERROR = '404.html';
const MOVIL = Object.freeze({ width: 390, height: 844 });
// Petición que se retiene para desplazarse antes de que acabe la carga
const ARCHIVO_COMPLETITUD = '**/completitud.json';
// Más que el alto de la página: el desplazamiento llega arriba del todo
const ALTO_DESPLAZAMIENTO = 100_000;
const ANCLAS = ['glosario', 'como-leer-cifras', 'fecha-publicacion', 'indicador-concentracion', 'sobre-legal'];

const textosPestanas = idioma => PESTANAS.map(({ clave }) => leerTraducciones(idioma).nav[clave]);

for (const idioma of IDIOMAS) {
  for (const { pagina, actual } of PAGINAS) {
    test(`/${idioma.ruta}${pagina}: las tres pestañas, también en móvil`, async ({ page }) => {
      await page.route(ARCHIVOS_CHART, cortar => cortar.abort());
      await page.setViewportSize(MOVIL);
      await page.goto(`/${idioma.ruta}${pagina}`);
      const pestanas = page.locator(ENLACES_PESTANAS);
      await expect(pestanas).toHaveText(textosPestanas(idioma.codigo));
      for (const enlace of await pestanas.all()) await expect(enlace).toBeInViewport({ ratio: 1 });
      const marcada = page.locator('.header-nav [aria-current="page"]');
      if (actual) await expect(marcada).toHaveText(leerTraducciones(idioma.codigo).nav[actual]);
      else await expect(marcada).toHaveCount(0);
      await expect(page.locator('dialog#modal-sobre, #btn-sobre-datos')).toHaveCount(0);
    });
  }
}

test(`/${PAGINA_ERROR}: las mismas tres pestañas`, async ({ page }) => {
  await page.goto(`/${PAGINA_ERROR}`);
  await expect(page.locator(ENLACES_PESTANAS)).toHaveText(textosPestanas(IDIOMAS[0].codigo));
});

for (const idioma of IDIOMAS) {
  for (const ancla of ANCLAS) {
    test(`/${idioma.ruta}sobre.html#${ancla} llega a datos.html#${ancla}`, async ({ page }) => {
      await page.goto(`/${idioma.ruta}sobre.html#${ancla}`);
      await expect(page).toHaveURL(new RegExp(`/${idioma.ruta}datos(\\.html)?#${ancla}$`));
      await expect(page.locator(`#${ancla}`)).toBeInViewport();
    });
  }

  test(`/${idioma.ruta}datos.html: no vuelve al ancla si el usuario ya se ha desplazado`, async ({ page }) => {
    // Se retiene la última tabla para desplazarse antes de que acabe la carga
    let soltar;
    const retenido = new Promise(resolver => { soltar = resolver; });
    await page.route(ARCHIVO_COMPLETITUD, async ruta => {
      await retenido;
      await ruta.continue();
    });
    // Sin desplazamiento suave, una vuelta al ancla se ve en el acto
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto(`/${idioma.ruta}datos.html#sobre-legal`, { waitUntil: 'domcontentloaded' });
    await expect(page.locator('#sobre-periodo')).toHaveText(/\d{4}/);
    // La rueda se repite: el navegador puede ignorarla mientras aún pinta
    await expect(async () => {
      await page.mouse.wheel(0, -ALTO_DESPLAZAMIENTO);
      expect(await page.evaluate('window.scrollY')).toBe(0);
    }).toPass();
    soltar();
    // La tabla retenida es lo último en llegar: con ella termina la carga
    await expect(page.locator('#anio-completitud')).toBeEnabled();
    await expect(page.locator('#sobre-legal')).not.toBeInViewport();
  });

  test(`/${idioma.ruta}datos.html: cada entrada del índice lleva a su sección`, async ({ page }) => {
    await page.goto(`/${idioma.ruta}datos.html`);
    await expect(page.locator('html')).toHaveAttribute('lang', idioma.codigo);
    const enlaces = page.locator('.indice-pagina a');
    const titulos = page.locator('main .section-title');
    await expect(enlaces).toHaveText(await titulos.allTextContents());
    expect(await enlaces.evaluateAll(lista => lista.map(a => a.getAttribute('href'))))
      .toEqual(await titulos.evaluateAll(lista => lista.map(t => `#${t.id}`)));
    await expect(page.locator('#sobre-periodo')).toHaveText(/\d{4}/);
  });

  test(`/${idioma.ruta}sobre.html: sin JavaScript queda la redirección y el enlace`, async ({ request }) => {
    const html = await (await request.get(`/${idioma.ruta}sobre.html`)).text();
    expect(html).toContain('<noscript><meta http-equiv="refresh" content="0; url=datos.html" /></noscript>');
    expect(html).toContain('<meta name="robots" content="noindex" />');
    expect(html).toContain('<a href="datos.html">');
  });
}
