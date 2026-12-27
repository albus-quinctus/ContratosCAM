/**
 * scripts/_qa-ocds.js
 *
 * Suite de tests de la exportación a OCDS (lib/ocds.js): las tablas de
 * equivalencias, la estructura del release package, la privacidad y el
 * paquete de un año de los contratos publicados.
 *
 * Uso: node scripts/_qa-ocds.js
 */

import fs from 'fs';
import path from 'path';
import { PUBLICADO_DIR, leerIndice, leerArchivoContratos } from './lib/almacen-contratos.js';
import { RAIZ } from './lib/comprobaciones.js';
import { enmascararDatos, nifsSinEnmascarar } from './lib/enmascarar-nif.js';
import { ESTADO, ESTADOS_VALIDOS } from './lib/estados.js';
import {
  CATEGORIA_OCDS, ESTADOS_OCDS, ESTADO_AWARD, ESTADO_CONTRACT, ESTADO_TENDER, MONEDA, PREFIJO_OCID, ROL, TAG,
  TIPOS_OCDS, paqueteDeArchivo,
} from './lib/ocds.js';
import { METODO_OCDS, PROCEDIMIENTO, PROCEDIMIENTOS_OCDS, PROCEDIMIENTOS_VALIDOS } from './lib/procedimientos.js';
import { assert, assertDeep, terminar } from './lib/qa.js';
import { TIPO, TIPOS_VALIDOS } from './lib/tipos.js';

const ANIO_REAL = '2016';

const { procedimientos: etiquetas } = JSON.parse(
  fs.readFileSync(path.join(RAIZ, 'src/web/locales/es.json'), 'utf8'));
const OPCIONES = { publicadoEn: '2026-01-02T03:04:05.000Z', etiquetas };

const paqueteDe = (entrada, contratos) => paqueteDeArchivo(entrada, enmascararDatos(contratos), OPCIONES);

const ordenadas = lista => [...lista].sort();

// ─────────────────────────────────────────────────────────────────────────────
console.log('\n📋 Tests: tablas de equivalencias');

const TABLAS = [
  { nombre: 'PROCEDIMIENTOS_OCDS', tabla: PROCEDIMIENTOS_OCDS, claves: PROCEDIMIENTOS_VALIDOS, codigos: METODO_OCDS },
  { nombre: 'TIPOS_OCDS', tabla: TIPOS_OCDS, claves: TIPOS_VALIDOS, codigos: CATEGORIA_OCDS },
];
for (const { nombre, tabla, claves, codigos } of TABLAS) {
  assertDeep(`${nombre} cubre todos los valores`, ordenadas(Object.keys(tabla)), ordenadas(claves));
  assert(`${nombre} usa códigos de OCDS`,
    Object.values(tabla).every(v => v === null || Object.values(codigos).includes(v)), true);
}
assertDeep('ESTADOS_OCDS cubre todos los estados', ordenadas(Object.keys(ESTADOS_OCDS)), ordenadas(ESTADOS_VALIDOS));
const CODIGOS_POR_SECCION = { tender: ESTADO_TENDER, award: ESTADO_AWARD, contract: ESTADO_CONTRACT, tag: TAG };
for (const [seccion, codigos] of Object.entries(CODIGOS_POR_SECCION)) {
  assert(`ESTADOS_OCDS usa códigos de OCDS en ${seccion}`,
    Object.values(ESTADOS_OCDS).every(e => e[seccion] === null || Object.values(codigos).includes(e[seccion])), true);
}
assertDeep('Todos los procedimientos tienen nombre en es.json',
  PROCEDIMIENTOS_VALIDOS.filter(p => !etiquetas[p]), []);

// ─────────────────────────────────────────────────────────────────────────────
// Comprobaciones comunes de un paquete

function clavesVacias(valor) {
  if (valor === null || valor === undefined) return 1;
  if (typeof valor !== 'object') return 0;
  return Object.values(valor).reduce((suma, v) => suma + clavesVacias(v), 0);
}

const conRol = (release, id, rol) => release.parties.some(p => p.id === id && p.roles.includes(rol));

const importesDe = release => [release.tender, ...(release.awards ?? []), ...(release.contracts ?? [])]
  .map(seccion => seccion.value).filter(Boolean);

const REGLAS_RELEASE = [
  { nombre: 'ocid con prefijo', cumple: r => r.ocid.startsWith(`${PREFIJO_OCID}-`) },
  { nombre: 'tag de la lista', cumple: r => r.tag.length > 0 && r.tag.every(t => Object.values(TAG).includes(t)) },
  { nombre: 'importes numéricos en euros', cumple: r => importesDe(r).every(v => v.currency === MONEDA && typeof v.amount === 'number') },
  { nombre: 'buyer en parties con su papel', cumple: r => !r.buyer || conRol(r, r.buyer.id, ROL.BUYER) },
  { nombre: 'suppliers en parties con su papel', cumple: r => (r.awards ?? []).every(a => (a.suppliers ?? []).every(s => conRol(r, s.id, ROL.SUPPLIER))) },
  { nombre: 'awards con id único', cumple: r => new Set((r.awards ?? []).map(a => a.id)).size === (r.awards ?? []).length },
  { nombre: 'awardID de un award', cumple: r => (r.contracts ?? []).every(c => r.awards.some(a => a.id === c.awardID)) },
  { nombre: 'sin claves undefined ni null', cumple: r => clavesVacias(r) === 0 },
];

function comprobarPaquete(paquete, total) {
  assert('Número de releases', paquete.releases.length, total);
  assert('ocid únicos', new Set(paquete.releases.map(r => r.ocid)).size, total);
  for (const { nombre, cumple } of REGLAS_RELEASE) {
    assertDeep(nombre, paquete.releases.filter(r => !cumple(r)).map(r => r.ocid), []);
  }
  assert('Sin NIF de persona física', nifsSinEnmascarar(paquete).length, 0);
}

// ─────────────────────────────────────────────────────────────────────────────
console.log('\n📋 Tests: contratos de prueba');

const NIF_PERSONA = '12345678Z';
const NIF_EMPRESA = 'B86048923';

const BASE = {
  expediente: 'EXP-1',
  objeto: 'Servicio de prueba',
  tipo: TIPO.SERVICIOS,
  procedimiento: PROCEDIMIENTO.ABIERTO,
  procedimiento_codigo: '1',
  estado: ESTADO.ADJUDICADO,
  organismo: 'Canal de Isabel II',
  importe: 100,
  valor_estimado: 120,
  cpv: '50750000',
  url_origen: 'https://example.org/contrato',
  fecha_publicacion: '2026-01-01',
  fecha_adjudicacion: '2026-02-01',
  fecha_actualizacion: '2026-02-02T10:00:00.000Z',
};
const EMPRESA = { adjudicatario: 'Empresa, S.L.', nif_adjudicatario: NIF_EMPRESA, entity_id: NIF_EMPRESA };
const PERSONA = { adjudicatario: 'Ana Pérez', nif_adjudicatario: NIF_PERSONA, entity_id: 'pf-00001' };

const CONTRATOS = [
  { ...BASE, ...EMPRESA, id: 'sin-lotes' },
  {
    ...BASE, ...EMPRESA, id: 'con-lotes',
    lotes: [
      { lote: '1', adjudicatario: EMPRESA.adjudicatario, nif_adjudicatario: NIF_EMPRESA, importe: 40 },
      { lote: '2', adjudicatario: PERSONA.adjudicatario, nif_adjudicatario: NIF_PERSONA, importe: 0 },
      { lote: '3', adjudicatario: null, nif_adjudicatario: null, importe: null },
    ],
  },
  { ...BASE, ...EMPRESA, id: 'formalizado', estado: ESTADO.FORMALIZADO, fecha_formalizacion: '2026-03-01' },
  { ...BASE, id: 'anulado', estado: ESTADO.ANULADO },
  { ...BASE, ...PERSONA, id: 'persona' },
  { ...BASE, ...PERSONA, id: 'nif-no-reconocido', nif_adjudicatario: `0${NIF_PERSONA}` },
  { ...BASE, id: 'ute', adjudicatario: 'UTE Uno - Dos', es_ute: true, miembros_ute: ['Uno', 'Dos'] },
  { ...BASE, id: 'sin-procedimiento', procedimiento: null, procedimiento_codigo: null, tipo: null, organismo: null },
  { ...BASE, id: 'sin-fecha', fecha_publicacion: null, fecha_adjudicacion: null, estado: ESTADO.EN_LICITACION },
];

const paquete = paqueteDe({ archivo: 'prueba.json' }, CONTRATOS);
comprobarPaquete(paquete, CONTRATOS.length);

const release = id => paquete.releases.find(r => r.ocid === `${PREFIJO_OCID}-${id}`);
assertDeep('Un award por lote', release('con-lotes').awards.map(a => a.value?.amount), [40, 0, undefined]);
assertDeep('Formalizado: etiquetas', release('formalizado').tag, [TAG.TENDER, TAG.AWARD, TAG.CONTRACT]);
assert('Formalizado: fecha de firma con hora', release('formalizado').contracts[0].dateSigned, '2026-03-01T00:00:00Z');
assertDeep('Anulado: etiqueta de cancelación', release('anulado').tag, [TAG.TENDER_CANCELLATION]);
assert('Persona física sin identifier',
  release('persona').parties.find(p => p.roles.includes(ROL.SUPPLIER)).identifier, undefined);
assert('NIF no reconocido sin identifier',
  release('nif-no-reconocido').parties.find(p => p.roles.includes(ROL.SUPPLIER)).identifier, undefined);
assert('Empresa con identifier',
  release('sin-lotes').parties.find(p => p.roles.includes(ROL.SUPPLIER)).identifier.id, NIF_EMPRESA);
assert('Sin procedimiento no hay método', release('sin-procedimiento').tender.procurementMethod, undefined);
assert('Detalle del procedimiento',
  release('sin-lotes').tender.procurementMethodDetails, `${etiquetas[PROCEDIMIENTO.ABIERTO]} (código 1)`);

// ─────────────────────────────────────────────────────────────────────────────
console.log(`\n📋 Tests: contratos publicados de ${ANIO_REAL}`);

const entrada = leerIndice(PUBLICADO_DIR).archivos.find(a => a.anio === ANIO_REAL);
comprobarPaquete(paqueteDe(entrada, leerArchivoContratos(PUBLICADO_DIR, entrada.archivo)), entrada.total);

terminar();
