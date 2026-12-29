/**
 * src/web/js/ranking-calculos.js
 *
 * Cálculos del ranking de adjudicatarios: agregación por empresa, órdenes,
 * cifras de cabecera y el resumen con la vista por defecto.
 *
 * Fuente única para ranking.html (js/ranking.js) y para el build, que lo
 * ejecuta (ver scripts/lib/calculos-web.js) para precalcular ese resumen: no
 * usa el DOM ni las traducciones. Usa CalculosCAM (js/calculos.js) y la
 * normalización de textos de Comun (js/comun.js), que van antes.
 */

;(function () {
'use strict';

const {
  VISTAS_IMPORTE, participaciones, claveEntidad, importeSumable, resumenImportes, compararTextos, concentracionAdjudicado,
  periodoReciente,
} = window.CalculosCAM;
const { normalizarTexto, claveNombre } = window.Comun;

// Empresas por página de la tabla y barras de la gráfica
const TAMANO_PAGINA = 50;
const TOP_GRAFICA = 10;

// Socios de UTE que se muestran como máximo en la ficha de una empresa
const MAX_SOCIOS_UTE = 10;

// Separador que sobra al final del nombre de un miembro de UTE
const PATRON_SEPARADOR_FINAL = /\s*;\s*$/;

// Vista de importes por defecto: la primera
const VISTA_POR_DEFECTO = VISTAS_IMPORTE[0];

// Mapa de criterio de ordenación → función comparadora
const ORDENADORES = Object.freeze({
  importe:   (a, b) => b.importeTotal  - a.importeTotal,
  contratos: (a, b) => b.numContratos  - a.numContratos,
  media:     (a, b) => b.importeMedio  - a.importeMedio,
  nombre:    (a, b) => compararTextos(a.nombre, b.nombre),
});

/**
 * Indica si un contrato con lotes de varias empresas no atribuye a nadie
 * ninguna parte de su importe (ningún lote trae importe).
 * @param {object} c - Contrato del listado
 * @returns {boolean}
 */
function quedaSinRepartir(c) {
  return Boolean(c.reparto_lotes) && importeSumable(c, c.importe) > 0
    && c.reparto_lotes.importe_propio == null
    && c.reparto_lotes.otros.every(empresa => empresa.importe == null);
}

/**
 * Agrupa los contratos por adjudicatario y calcula métricas por empresa.
 *
 * Estrategia de agrupación (en orden de preferencia):
 *   1. Si el contrato tiene `entity_id` (asignado por resolve-entities.js)
 *      → agrupa por entity_id. Máxima precisión.
 *   2. Fallback: `nif_adjudicatario` → agrupa por NIF.
 *   3. Sin NIF ni entity_id → agrupa por nombre normalizado (lowercase, sin
 *      tildes, sin puntuación societaria).
 *
 * El nombre mostrado es el más frecuente dentro del grupo (empate → más largo).
 * Solo incluye contratos con adjudicatario definido. Un contrato con lotes
 * adjudicados a varias empresas cuenta en cada una con el importe de sus lotes.
 *
 * @param {Array} contratos
 * @returns {Array} ranking ordenado por importe total desc
 */
function construirRanking(contratos) {
  const mapa = new Map();

  for (const c of contratos) {
    for (const { empresa, importe } of participaciones(c)) {
      const clave = claveEntidad(empresa, claveNombre);

      if (!mapa.has(clave)) {
        mapa.set(clave, {
          clave,
          nif: empresa.nif_adjudicatario || null,
          frecuenciaNombres: new Map(),
          contratos: [],
          importePorContrato: new Map(),
          importeTotal: 0,
          tipos: new Set(),
          organismos: new Set(),
          categorias: new Set(),
          esUte: false,
          miembrosUte: [],
        });
      }

      const entrada = mapa.get(clave);
      entrada.importeTotal += importe;

      // Una empresa con varios lotes del mismo contrato cuenta el contrato una vez
      if (entrada.importePorContrato.has(c)) {
        entrada.importePorContrato.set(c, entrada.importePorContrato.get(c) + importe);
        continue;
      }
      entrada.importePorContrato.set(c, importe);

      if (!entrada.nif && empresa.nif_adjudicatario) entrada.nif = empresa.nif_adjudicatario;
      if (empresa.es_ute) {
        entrada.esUte = true;
        if (empresa.miembros_ute && empresa.miembros_ute.length > 0 && entrada.miembrosUte.length === 0) {
          entrada.miembrosUte = empresa.miembros_ute;
        }
      }

      const nombreLimpio = empresa.adjudicatario.trim();
      entrada.frecuenciaNombres.set(
        nombreLimpio,
        (entrada.frecuenciaNombres.get(nombreLimpio) || 0) + 1
      );

      entrada.contratos.push(c);
      if (c.tipo) entrada.tipos.add(c.tipo);
      if (c.organismo) entrada.organismos.add(c.organismo);
      if (c.categoria_organismo) entrada.categorias.add(c.categoria_organismo);
    }
  }

  const ranking = [...mapa.values()].map(entrada => {
    const n = entrada.contratos.length;
    const [nombreCanónico] = [...entrada.frecuenciaNombres.entries()]
      .sort((a, b) => b[1] - a[1] || b[0].length - a[0].length);

    return {
      clave: entrada.clave,
      nombre: nombreCanónico[0],
      nif: entrada.nif,
      textoBusqueda: normalizarTexto([nombreCanónico[0], entrada.nif || '', ...entrada.miembrosUte].join(' ')),
      numContratos: n,
      importeTotal: entrada.importeTotal,
      importeMedio: n > 0 ? entrada.importeTotal / n : 0,
      tipos: [...entrada.tipos].sort(),
      organismos: [...entrada.organismos].sort(),
      categorias: [...entrada.categorias].sort(),
      contratos: entrada.contratos,
      importePorContrato: entrada.importePorContrato,
      esUte: entrada.esUte,
      miembrosUte: entrada.miembrosUte,
      // Participaciones en UTEs (se calcula después)
      participacionesUte: [],
      get numUtes() { return this.participacionesUte.length; },
      numContratosUte: 0,
      importeUteEstimado: 0,
    };
  });

  // ── Calcular participaciones en UTEs para cada empresa ──────────────────
  // Para cada UTE con miembros conocidos, buscar las empresas miembro en el ranking
  // y añadir la participación (contrato + importe dividido entre miembros)
  const rankingPorNombre = new Map();
  for (const r of ranking) {
    rankingPorNombre.set(claveNombre(r.nombre), r);
  }

  for (const r of ranking) {
    if (!r.esUte || r.miembrosUte.length === 0) continue;
    const numMiembros = r.miembrosUte.length;
    const importePorMiembro = r.importeTotal / numMiembros;
    // Cada miembro con su nombre en el ranking; la lista de la fuente puede traer
    // puntuación sobrante
    const miembros = r.miembrosUte.map(miembro =>
      rankingPorNombre.get(claveNombre(miembro))?.nombre ?? miembro.replace(PATRON_SEPARADOR_FINAL, ''));

    for (const miembro of r.miembrosUte) {
      const entradaMiembro = rankingPorNombre.get(claveNombre(miembro));
      if (entradaMiembro) {
        entradaMiembro.participacionesUte.push({
          nombreUte: r.nombre,
          numContratos: r.numContratos,
          importeTotal: r.importeTotal,
          importeEstimado: importePorMiembro,
          numMiembros: numMiembros,
          miembros,
        });
        entradaMiembro.numContratosUte += r.numContratos;
        entradaMiembro.importeUteEstimado += importePorMiembro;
      }
    }
  }

  ranking.sort(ORDENADORES.importe);
  return ranking;
}

/**
 * Con quién comparte UTE una empresa: los demás miembros de las UTE en las que
 * participa. El importe compartido es el estimado por miembro de cada una.
 * @param {object} entrada - Empresa del ranking
 * @returns {Array<{ nombre: string, numUtes: number, importeEstimado: number }>}
 *   Los MAX_SOCIOS_UTE con más UTE compartidas y, a igualdad, más importe
 */
function sociosUte(entrada) {
  const propia = claveNombre(entrada.nombre);
  const socios = new Map();
  for (const { miembros, importeEstimado } of entrada.participacionesUte) {
    const deLaUte = new Map(miembros.map(miembro => [claveNombre(miembro), miembro]));
    deLaUte.delete(propia);
    for (const [clave, nombre] of deLaUte) {
      const socio = socios.get(clave) || { nombre, numUtes: 0, importeEstimado: 0 };
      socio.numUtes++;
      socio.importeEstimado += importeEstimado;
      socios.set(clave, socio);
    }
  }
  return [...socios.values()]
    .sort((a, b) => b.numUtes - a.numUtes || b.importeEstimado - a.importeEstimado)
    .slice(0, MAX_SOCIOS_UTE);
}

/**
 * @param {object[]} contratos - Contratos distintos
 * @returns {{ total: number, resumen: object, sinRepartir: number, importeSinRepartir: number }}
 */
function cifrasDeContratos(contratos) {
  const sinRepartir = contratos.filter(quedaSinRepartir);
  return {
    total: contratos.length,
    resumen: resumenImportes(contratos),
    sinRepartir: sinRepartir.length,
    importeSinRepartir: sinRepartir.reduce((s, c) => s + c.importe, 0),
  };
}

/**
 * Ranking de unos contratos en una vista de importes, y lo que depende solo de
 * la vista y de los años, para no recalcularlo con cada búsqueda.
 * @param {object[]} contratos - Contratos de los años marcados
 * @param {{ valor: string, admite: (c: object) => boolean }} vista - Ver CalculosCAM.VISTAS_IMPORTE
 * @returns {{ ranking: object[], contratosRanking: object[], cifras: object, notaVista: object }}
 */
function rankingDeVista(contratos, vista) {
  const admitidos = contratos.filter(vista.admite);
  const ranking = construirRanking(admitidos);
  // Distintos: uno que reparte lotes entre varias empresas está en varias entradas
  const contratosRanking = [...new Set(ranking.flatMap(e => e.contratos))];
  return {
    ranking,
    contratosRanking,
    cifras: cifrasDeContratos(contratosRanking),
    notaVista: {
      // Las copias no entran en el ranking: se cuentan las de la vista
      duplicados: resumenImportes(admitidos.filter(c => c.adjudicatario)).duplicados,
      // Adjudicados a un genérico («Varios adjudicatarios») sin lotes que digan a quién
      genericos: admitidos.filter(c => c.adjudicatario_generico && !c.duplicado_de && !c.reparto_lotes).length,
      // En la vista por defecto, los acuerdos marco que se ven en la otra
      acuerdosMarcoAparte: vista.valor === VISTA_POR_DEFECTO.valor
        ? contratos.filter(c => c.acuerdo_marco && c.adjudicatario && !c.duplicado_de).length
        : 0,
    },
  };
}

/**
 * Cifras de cabecera de unas entradas del ranking.
 * @param {object[]} entradas - En el orden en que se muestran
 * @param {number} contratos - Contratos distintos que reúnen
 * @returns {{ adjudicatarios: number, contratos: number, importe: number, primero: string|null }}
 */
function totalesRanking(entradas, contratos) {
  return {
    adjudicatarios: entradas.length,
    contratos,
    importe: entradas.reduce((s, e) => s + e.importeTotal, 0),
    primero: entradas.length > 0 ? entradas[0].nombre : null,
  };
}

/**
 * Lo que la nota de las cifras dice que no está sumado.
 * @param {object} notaVista - Ver rankingDeVista
 * @param {ReturnType<typeof cifrasDeContratos>} cifras - De los contratos del ranking filtrado
 * @returns {object}
 */
function notaRanking(notaVista, { resumen, sinRepartir, importeSinRepartir }) {
  return {
    ...notaVista,
    anulados: resumen.anulados,
    fueraDeTotales: resumen.fueraDeTotales,
    sinImporte: resumen.sinImporte,
    sinRepartir,
    importeSinRepartir,
  };
}

/** @returns {object} Lo que pinta la tabla de una entrada */
function filaResumen({ nombre, nif, esUte, numUtes, numContratos, importeTotal, importeMedio, tipos }) {
  return { nombre, nif, esUte, numUtes, numContratos, importeTotal, importeMedio, tipos };
}

/**
 * Lo que pinta la página del ranking sin filtros, en la vista por defecto.
 * @param {object[]} contratos - Contratos de los años por defecto
 * @param {string|null} generadoEn - meta.generado_en
 * @returns {{ periodo: object|null, concentracion: object, totales: object, nota: object, filas: object[] }}
 *   `filas`: la primera página, ordenada por importe
 */
function resumenRanking(contratos, generadoEn) {
  const { ranking, contratosRanking, cifras, notaVista } = rankingDeVista(contratos, VISTA_POR_DEFECTO);
  return {
    periodo: periodoReciente(contratos, generadoEn),
    concentracion: concentracionAdjudicado(contratos),
    totales: totalesRanking(ranking, contratosRanking.length),
    nota: notaRanking(notaVista, cifras),
    filas: ranking.slice(0, TAMANO_PAGINA).map(filaResumen),
  };
}

window.RankingCAM = Object.freeze({
  MAX_SOCIOS_UTE,
  sociosUte,
  TAMANO_PAGINA,
  TOP_GRAFICA,
  ORDENADORES,
  cifrasDeContratos,
  rankingDeVista,
  totalesRanking,
  notaRanking,
  resumenRanking,
});

})();
