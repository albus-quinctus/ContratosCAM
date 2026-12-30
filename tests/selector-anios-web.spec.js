/**
 * tests/selector-anios-web.spec.js
 *
 * El selector de años: el texto de su botón, los atajos, las barras de cada
 * año, el deslizador, cuándo se aplica lo marcado y cómo se maneja con el
 * teclado. Los años salen del índice publicado.
 *
 * Uso: npm run test:web
 */

import { test, expect } from '@playwright/test';
import {
  ARCHIVOS_CHART, BOTON_ANIOS, RUTA_INDICE, VER_ANIOS, abrirSelectorAnios, leerTraducciones,
} from './utilidades.js';

const PAGINAS = [
  { idioma: 'es', ruta: '/', locale: 'es-ES' },
  { idioma: 'en', ruta: '/en/', locale: 'en-GB' },
  { idioma: 'es', ruta: '/ranking.html', locale: 'es-ES' },
  { idioma: 'es', ruta: '/ranking.html#administraciones', locale: 'es-ES' },
  { idioma: 'en', ruta: '/en/ranking.html#administraciones', locale: 'en-GB' },
];
const PANEL = '.anios-panel';
const TEXTO_BOTON = '.anios-boton-texto';
const RESUMEN = '.anios-resumen';
const MARCADAS = '#selector-anios-casillas input:checked';
const atajo = (page, texto) => page.locator('.anios-atajo', { hasText: texto });
const casilla = (page, anio) => page.locator(`#selector-anios-casillas input[value$="/${anio}.json"]`);
const barra = (page, anio) => page.locator('.anio-barra', { has: page.locator(`input[value$="/${anio}.json"]`) });

/** @returns {Promise<Array<{anio: string, total: number}>>} Años del índice, del más reciente al más antiguo */
async function aniosDelIndice(request) {
  const { archivos } = await (await request.get(RUTA_INDICE)).json();
  return archivos.filter(a => a.anio);
}

/** Abre la página y espera a que el selector se pueda usar */
async function abrir(page, ruta) {
  const errores = [];
  page.on('pageerror', error => errores.push(error.message));
  await page.route(ARCHIVOS_CHART, cortar => cortar.abort());
  await page.goto(ruta);
  await expect(page.locator(VER_ANIOS)).toBeEnabled();
  return errores;
}

for (const { idioma, ruta, locale } of PAGINAS) {
  test(`${ruta}: atajos, años sueltos, deslizador y Escape`, async ({ page, request }) => {
    const anios = await aniosDelIndice(request);
    const textos = leerTraducciones(idioma).anios;
    const reciente = anios[0].anio;
    const porDefecto = `${anios[1].anio} – ${reciente}`;
    const contratos = lista => textos.contratos_other.replace('{{count, number}}',
      anios.filter(a => lista.includes(a.anio)).reduce((suma, a) => suma + a.total, 0)
        .toLocaleString(locale, { useGrouping: 'always' }));
    const errores = await abrir(page, ruta);

    await expect(page.locator(TEXTO_BOTON)).toHaveText(porDefecto);
    await expect(page.locator(BOTON_ANIOS)).toHaveAttribute('aria-expanded', 'false');
    await expect(page.locator(PANEL)).toBeHidden();
    await abrirSelectorAnios(page);
    await expect(page.locator(BOTON_ANIOS)).toHaveAttribute('aria-expanded', 'true');
    await expect(page.getByText(textos.aviso)).toBeVisible();
    await expect(page.locator('.anio-barra').last()).toBeInViewport();
    await expect(casilla(page, '2019')).toHaveAttribute('aria-label',
      textos.barra.replace('{{anio}}', '2019').replace('{{contratos}}', contratos(['2019'])));
    await expect(page.locator('.anios-atajo[aria-pressed="true"]'))
      .toHaveText(textos.ultimos.replace('{{count, number}}', '2'));

    // Las barras solo cambian lo pendiente: nada se carga ni va a la URL
    await barra(page, '2019').click();
    await barra(page, reciente).click();
    await barra(page, anios[1].anio).click();
    await barra(page, '2024').click();
    await expect(page.locator(TEXTO_BOTON)).toHaveText('2019, 2024');
    await expect(page.locator(RESUMEN)).toHaveText(contratos(['2019', '2024']));
    await expect(page).not.toHaveURL(/anios=/);

    // Escape recupera lo aplicado
    await page.keyboard.press('Escape');
    await expect(page.locator(PANEL)).toBeHidden();
    await expect(page.locator(BOTON_ANIOS)).toBeFocused();
    await expect(page.locator(TEXTO_BOTON)).toHaveText(porDefecto);
    await expect(page.locator(MARCADAS)).toHaveCount(2);

    await abrirSelectorAnios(page);
    for (const anio of [reciente, anios[1].anio, '2019', '2024']) await barra(page, anio).click();
    await page.locator(VER_ANIOS).click();
    await expect(page.locator(PANEL)).toBeHidden();
    await expect(page).toHaveURL(/anios=2024(,|%2C)2019/);
    await expect(page.locator(TEXTO_BOTON)).toHaveText('2019, 2024');

    // El deslizador marca un tramo seguido
    await abrirSelectorAnios(page);
    const desde = page.getByRole('slider', { name: textos.desde });
    const hasta = page.getByRole('slider', { name: textos.hasta });
    const antiguos = [...anios].reverse().map(a => a.anio);
    await hasta.fill(String(antiguos.indexOf('2023')));
    await desde.fill(String(antiguos.indexOf('2019')));
    await expect(page.locator(TEXTO_BOTON)).toHaveText('2019 – 2023');
    await expect(page.locator(MARCADAS)).toHaveCount(5);
    // Pasarse de un extremo arrastra al otro
    await desde.fill(String(antiguos.indexOf('2024')));
    await expect(hasta).toHaveAttribute('aria-valuetext', '2024');
    await expect(page.locator(TEXTO_BOTON)).toHaveText('2024');

    await atajo(page, textos.todos).click();
    await expect(page.locator(PANEL)).toBeHidden();
    await expect(page.locator(TEXTO_BOTON)).toHaveText(textos.todosElegidos);
    await expect(page).toHaveURL(/anios=/);

    await abrirSelectorAnios(page);
    await atajo(page, textos.esteAnio).click();
    await expect(page.locator(TEXTO_BOTON)).toHaveText(reciente);
    await expect(page).toHaveURL(new RegExp(`anios=${reciente}(#|&|$)`));
    expect(errores).toEqual([]);
  });
}

test('se maneja con el teclado', async ({ page, request }) => {
  const [{ anio: reciente }, { anio: anterior }] = await aniosDelIndice(request);
  await abrir(page, '/');
  await page.locator(BOTON_ANIOS).focus();
  await page.keyboard.press('Enter');
  await casilla(page, anterior).focus();
  await page.keyboard.press('Space');
  await expect(page.locator(TEXTO_BOTON)).toHaveText(reciente);
  // De la última barra, con Tab, al primer extremo del deslizador
  await casilla(page, reciente).focus();
  await page.keyboard.press('Tab');
  await expect(page.locator('.anios-rango input').first()).toBeFocused();
  await page.keyboard.press('ArrowLeft');
  await expect(page.locator(MARCADAS)).toHaveCount(2);
  await page.locator(VER_ANIOS).focus();
  await page.keyboard.press('Enter');
  await expect(page.locator(PANEL)).toBeHidden();
  await expect(page.locator(BOTON_ANIOS)).toBeFocused();
});

test('un enlace con años los muestra en el botón y en las barras', async ({ page }) => {
  await abrir(page, '/?anios=2024,2019');
  await expect(page.locator(TEXTO_BOTON)).toHaveText('2019, 2024');
  await expect(page.locator(MARCADAS)).toHaveCount(2);
  await abrirSelectorAnios(page);
  await page.keyboard.press('Escape');
  await expect(page.locator(TEXTO_BOTON)).toHaveText('2019, 2024');
});
