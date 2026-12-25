/**
 * scripts/correcciones/index.js
 *
 * Registro de las correcciones de los contratos almacenados. Cada fichero
 * NNN-nombre.js de esta carpeta es una corrección y su nombre, sin la
 * extensión, es su id. Se aplican en el orden de su número, una sola vez
 * cada una: la que ya está en el registro de cargas no se repite
 * (ver scripts/corregir-datos.js).
 *
 * Cada módulo exporta por defecto:
 *   motivo              ← por qué se corrige; queda en el registro de cargas
 *   corregir(contrato)  ← el contrato corregido, o null si no hay nada que corregir; no lo modifica
 *   cambio(original)    ← fila del resumen que describe lo que cambia, sin el total
 *   describir(cambio)   ← texto de esa fila
 */

import fs from 'fs';
import path from 'path';
import { fileURLToPath, pathToFileURL } from 'url';
import { TIPO_CARGA } from '../lib/almacen-contratos.js';
import { MOTIVO_LIMPIEZA_TEXTOS } from '../lib/correccion-textos.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

/** Nombre de los ficheros de corrección */
export const PATRON_CORRECCION = /^\d{3}-[a-z0-9-]+\.js$/;

/** Correcciones disponibles, en el orden en que se aplican */
export const CORRECCIONES = Object.freeze(await Promise.all(fs.readdirSync(__dirname)
  .filter(fichero => PATRON_CORRECCION.test(fichero))
  .sort()
  .map(async fichero => {
    const { default: correccion } = await import(pathToFileURL(path.join(__dirname, fichero)));
    return Object.freeze({ id: path.basename(fichero, '.js'), ...correccion });
  })));

/** Campo de la entrada del registro de cargas con el id de la corrección */
export const CAMPO_ID = 'correccion';

/**
 * Correcciones aplicadas antes de que las cargas anotaran su id: motivo
 * registrado → id. Es un dato congelado: son los motivos que se guardaron
 * entonces.
 */
export const ID_POR_MOTIVO_ANTERIOR = Object.freeze({
  'Procedimientos según la lista CODICE 2.13 (SyndicationTenderingProcessCode)': '001-procedimientos-placsp',
  'Procedimientos de TED según la lista PR_PROC (TED_EXPORT R2.0.9); null donde la etiqueta guardada no permite deducirlo': '002-procedimientos-ted',
  [MOTIVO_LIMPIEZA_TEXTOS]: '006-limpieza-textos',
});

/**
 * Correcciones que constan en el registro de cargas, reconocidas por su id o,
 * en las cargas que no lo anotaban, por su motivo.
 * @param {object[]} cargas
 * @returns {Map<string, string>} id → fecha en que se aplicó
 */
export function idsAplicados(cargas) {
  return new Map(cargas
    .filter(carga => carga.tipo === TIPO_CARGA.CORRECCION)
    .map(carga => [carga[CAMPO_ID] ?? ID_POR_MOTIVO_ANTERIOR[carga.motivo], carga.fecha])
    .filter(([id]) => id !== undefined));
}

/**
 * Aplica una corrección a todos los contratos.
 * @param {object[]} contratos
 * @param {{ corregir: function(object): (object|null), cambio: function(object): object }} correccion
 * @returns {{ contratos: object[], modificados: number, cambios: object[] }}
 *   Los contratos (corregidos o tal cual), cuántos cambian y el recuento por
 *   cambio, en orden de aparición
 */
export function aplicarCorreccion(contratos, correccion) {
  const porCambio = new Map();
  let modificados = 0;
  const resultado = contratos.map(contrato => {
    const corregido = correccion.corregir(contrato);
    if (!corregido) return contrato;
    const cambio = correccion.cambio(contrato);
    const clave = JSON.stringify(cambio);
    porCambio.set(clave, { ...cambio, total: (porCambio.get(clave)?.total ?? 0) + 1 });
    modificados++;
    return corregido;
  });
  return { contratos: resultado, modificados, cambios: [...porCambio.values()] };
}
