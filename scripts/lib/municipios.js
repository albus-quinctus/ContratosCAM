/**
 * scripts/lib/municipios.js
 *
 * Qué organismos contratantes son de cada ayuntamiento de la Comunidad de
 * Madrid. Lo usan las fichas de ayuntamiento, sus feeds y el sitemap.
 *
 * Se distinguen dos vínculos, que se deducen solo del nombre del organismo:
 *
 *   órgano  ← el propio ayuntamiento contrata (Alcaldía, Junta de Gobierno,
 *             Pleno, concejalías y, en Madrid, áreas de gobierno y distritos).
 *             Sus contratos se suman en la ficha del ayuntamiento.
 *   ente    ← empresa, organismo autónomo, patronato… municipal. Se lista
 *             aparte y no se suma.
 *
 * Ante la duda no hay vínculo: es preferible no listar a listar mal.
 */

/** Clases de vínculo de un organismo con un ayuntamiento */
export const VINCULO = Object.freeze({ ORGANO: 'organo', ENTE: 'ente' });

const MADRID = 'Madrid';

/** Municipios de la Comunidad de Madrid, con el nombre que se muestra */
export const MUNICIPIOS = Object.freeze([
  'Ajalvir', 'Alameda del Valle', 'Alcalá de Henares', 'Alcobendas', 'Alcorcón', 'Aldea del Fresno', 'Algete',
  'Alpedrete', 'Ambite', 'Anchuelo', 'Aranjuez', 'Arganda del Rey', 'Arroyomolinos', 'Batres',
  'Becerril de la Sierra', 'Belmonte de Tajo', 'Berzosa del Lozoya', 'Boadilla del Monte', 'Braojos',
  'Brea de Tajo', 'Brunete', 'Buitrago del Lozoya', 'Bustarviejo', 'Cabanillas de la Sierra', 'Cadalso de los Vidrios',
  'Camarma de Esteruelas', 'Campo Real', 'Canencia', 'Carabaña', 'Casarrubuelos', 'Cenicientos', 'Cercedilla',
  'Cervera de Buitrago', 'Chapinería', 'Chinchón', 'Ciempozuelos', 'Cobeña', 'Collado Mediano', 'Collado Villalba',
  'Colmenar de Oreja', 'Colmenar del Arroyo', 'Colmenar Viejo', 'Colmenarejo', 'Corpa', 'Coslada',
  'Cubas de la Sagra', 'Daganzo de Arriba', 'El Álamo', 'El Atazar', 'El Berrueco', 'El Boalo', 'El Escorial',
  'El Molar', 'El Vellón', 'Estremera', 'Fresnedillas de la Oliva', 'Fresno de Torote', 'Fuenlabrada',
  'Fuente el Saz de Jarama', 'Fuentidueña de Tajo', 'Galapagar', 'Garganta de los Montes',
  'Gargantilla del Lozoya y Pinilla de Buitrago', 'Gascones', 'Getafe', 'Griñón', 'Guadalix de la Sierra',
  'Guadarrama', 'Horcajo de la Sierra-Aoslos', 'Horcajuelo de la Sierra', 'Hoyo de Manzanares', 'Humanes de Madrid',
  'La Acebeda', 'La Cabrera', 'La Hiruela', 'La Serna del Monte', 'Las Rozas de Madrid', 'Leganés', 'Loeches',
  'Los Molinos', 'Los Santos de la Humosa', 'Lozoya', 'Lozoyuela-Navas-Sieteiglesias', 'Madarcos', MADRID,
  'Majadahonda', 'Manzanares el Real', 'Meco', 'Mejorada del Campo', 'Miraflores de la Sierra',
  'Montejo de la Sierra', 'Moraleja de Enmedio', 'Moralzarzal', 'Morata de Tajuña', 'Móstoles', 'Navacerrada',
  'Navalafuente', 'Navalagamella', 'Navalcarnero', 'Navarredonda y San Mamés', 'Navas del Rey', 'Nuevo Baztán',
  'Olmeda de las Fuentes', 'Orusco de Tajuña', 'Paracuellos de Jarama', 'Parla', 'Patones', 'Pedrezuela',
  'Pelayos de la Presa', 'Perales de Tajuña', 'Pezuela de las Torres', 'Pinilla del Valle', 'Pinto',
  'Piñuécar-Gandullas', 'Pozuelo de Alarcón', 'Pozuelo del Rey', 'Prádena del Rincón', 'Puebla de la Sierra',
  'Puentes Viejas', 'Quijorna', 'Rascafría', 'Redueña', 'Ribatejada', 'Rivas-Vaciamadrid', 'Robledillo de la Jara',
  'Robledo de Chavela', 'Robregordo', 'Rozas de Puerto Real', 'San Agustín del Guadalix', 'San Fernando de Henares',
  'San Lorenzo de El Escorial', 'San Martín de la Vega', 'San Martín de Valdeiglesias', 'San Sebastián de los Reyes',
  'Santa María de la Alameda', 'Santorcaz', 'Serranillos del Valle', 'Sevilla la Nueva', 'Somosierra',
  'Soto del Real', 'Talamanca de Jarama', 'Tielmes', 'Titulcia', 'Torrejón de Ardoz', 'Torrejón de la Calzada',
  'Torrejón de Velasco', 'Torrelaguna', 'Torrelodones', 'Torremocha de Jarama', 'Torres de la Alameda',
  'Tres Cantos', 'Valdaracete', 'Valdeavero', 'Valdelaguna', 'Valdemanco', 'Valdemaqueda', 'Valdemorillo',
  'Valdemoro', 'Valdeolmos-Alalpardo', 'Valdepiélagos', 'Valdetorres de Jarama', 'Valdilecha',
  'Valverde de Alcalá', 'Velilla de San Antonio', 'Venturada', 'Villa del Prado', 'Villaconejos', 'Villalbilla',
  'Villamanrique de Tajo', 'Villamanta', 'Villamantilla', 'Villanueva de la Cañada', 'Villanueva de Perales',
  'Villanueva del Pardillo', 'Villar del Olmo', 'Villarejo de Salvanés', 'Villaviciosa de Odón',
  'Villavieja del Lozoya', 'Zarzalejo',
]);

/** Otras formas con que las fuentes escriben un municipio */
const VARIANTES_MUNICIPIO = Object.freeze({
  'Las Rozas de Madrid': ['Las Rozas'],
  'Arganda del Rey': ['Arganda'],
  'Berzosa del Lozoya': ['Berzosa de Lozoya'],
  'Braojos': ['Braojos de la Sierra'],
  'El Escorial': ['La Leal Villa de El Escorial'],
  'Gargantilla del Lozoya y Pinilla de Buitrago': ['Gargantilla del Lozoyo y Pinilla de Buitrago'],
});

/** Distritos del Ayuntamiento de Madrid */
const DISTRITOS_MADRID = Object.freeze([
  'Arganzuela', 'Barajas', 'Carabanchel', 'Centro', 'Chamartín', 'Chamberí', 'Ciudad Lineal', 'Fuencarral-El Pardo',
  'Hortaleza', 'Latina', 'Moncloa-Aravaca', 'Moratalaz', 'Puente de Vallecas', 'Retiro', 'Salamanca',
  'San Blas-Canillejas', 'Tetuán', 'Usera', 'Vicálvaro', 'Villa de Vallecas', 'Villaverde',
]);

/**
 * @param {string} texto
 * @returns {string} En minúsculas, sin tildes ni signos y con un espacio entre palabras
 */
function normalizar(texto) {
  return texto.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
}

// Cada forma normalizada y su municipio, las más largas primero: «Las Rozas de
// Madrid» se reconoce antes que «Madrid»
const FORMAS_MUNICIPIO = Object.freeze(MUNICIPIOS
  .flatMap(municipio => [municipio, ...(VARIANTES_MUNICIPIO[municipio] ?? [])]
    .map(forma => /** @type {[string, string]} */ ([normalizar(forma), municipio])))
  .sort((a, b) => b[0].length - a[0].length));
const MUNICIPIO_POR_FORMA = new Map(FORMAS_MUNICIPIO);
const DISTRITOS = new Set(DISTRITOS_MADRID.map(normalizar));

/** @returns {string|null} El municipio que se llama así */
const municipioLlamado = texto => MUNICIPIO_POR_FORMA.get(normalizar(texto)) ?? null;

/**
 * Nombres de los órganos de un ayuntamiento, en el orden en que se prueban:
 * cada regla dice de qué municipio es el nombre que casa con su patrón.
 */
const REGLAS_ORGANO = Object.freeze([
  {
    // «Ayuntamiento de X», y sus órganos; «del Molar» es «el Molar»
    patron: /^(?:(?:Alcald[ií]a|Junta de Gobierno(?: Local)?|Pleno|Concejal(?:[ií]as?)?|Coordinador General|Asamblea Vecinal|[ÁA]rea (?:de )?Gobierno)(?![\p{L}]).*?)??Ayuntamiento\s+(?:de\s+|d(?=el\s))?([^,]+)/iu,
    municipio: ([, nombre]) => municipioLlamado(nombre),
  },
  {
    // Las áreas de gobierno que no dicen de qué ayuntamiento son de Madrid
    patron: /^[ÁA]rea (?:de )?Gobierno (?!.*Ayuntamiento)/i,
    municipio: () => MADRID,
  },
  {
    patron: /^Distrito (?:de )?(.+)$/i,
    municipio: ([, distrito]) => (DISTRITOS.has(normalizar(distrito)) ? MADRID : null),
  },
  {
    // Órganos de Madrid cuyo nombre no lo dice: revisados por sus contratos
    patron: /^(?:Coordinaci[oó]n General de la Alcald[ií]a|Tribunal Econ[oó]mico-Administrativo Municipal de Madrid|Presidencia del Pleno|Secretar[ií]a General del Pleno|Oficina Municipal contra el Fraude y la Corrupci[oó]n)$/i,
    municipio: () => MADRID,
  },
]);

/** Entes municipales cuyo nombre no basta para reconocerlos con las marcas */
const ENTES_CONOCIDOS = Object.freeze([
  { patron: /^Madrid Destino\b/i, municipio: MADRID },
  { patron: /^Madrid Calle 30\b/i, municipio: MADRID },
  { patron: /^Organismo Aut[oó]nomo (?:Agencia para el Empleo de Madrid|Agencia Tributaria Madrid|Madrid Salud)$/i, municipio: MADRID },
  { patron: /\bMERCAMADRID\b/i, municipio: MADRID },
  { patron: /^Club de Campo Villa de Madrid\b/i, municipio: MADRID },
  { patron: /\bGetafe Iniciativas\b/i, municipio: 'Getafe' },
  { patron: /\bM[oó]stoles Desarrollo Promoci[oó]n Econ[oó]mica\b/i, municipio: 'Móstoles' },
  { patron: /\bAlcal[aá] Desarrollo\b/i, municipio: 'Alcalá de Henares' },
  { patron: /\bAuxiliar de Servicios de Pinto\b/i, municipio: 'Pinto' },
  { patron: /\bFuenlabrada Medios de Comunicaci[oó]n\b/i, municipio: 'Fuenlabrada' },
  { patron: /\bGesti[oó]n de Servicios de Algete\b/i, municipio: 'Algete' },
]);

/** Sin una de estas palabras, mencionar un municipio no hace municipal a un ente */
const PATRON_MARCA_MUNICIPAL = /\b(?:municipal|municipales|ayuntamiento)\b/i;

/** Nunca son entes de un ayuntamiento, se llamen como se llamen */
const PATRON_NUNCA_MUNICIPAL = /hospital|universi|mancomunidad|comunidad de madrid/i;

/**
 * @param {string} nombre
 * @returns {string|null} El único municipio que menciona; null si ninguno o varios
 */
function municipioMencionado(nombre) {
  let resto = ` ${normalizar(nombre)} `;
  const mencionados = new Set();
  for (const [forma, municipio] of FORMAS_MUNICIPIO) {
    if (!resto.includes(` ${forma} `)) continue;
    mencionados.add(municipio);
    resto = resto.replaceAll(` ${forma} `, ' | ');
  }
  return mencionados.size === 1 ? [...mencionados][0] : null;
}

/** @returns {string|null} El municipio del que es órgano */
function municipioDeOrgano(nombre) {
  const regla = REGLAS_ORGANO.find(({ patron }) => patron.test(nombre));
  return regla ? regla.municipio(nombre.match(regla.patron)) : null;
}

/** @returns {string|null} El municipio del que es ente */
function municipioDeEnte(nombre) {
  if (PATRON_NUNCA_MUNICIPAL.test(nombre)) return null;
  const conocido = ENTES_CONOCIDOS.find(({ patron }) => patron.test(nombre));
  if (conocido) return conocido.municipio;
  return PATRON_MARCA_MUNICIPAL.test(nombre) ? municipioMencionado(nombre) : null;
}

const DEDUCCIONES = Object.freeze([
  { vinculo: VINCULO.ORGANO, municipioDe: municipioDeOrgano },
  { vinculo: VINCULO.ENTE, municipioDe: municipioDeEnte },
]);

/**
 * @param {string} nombre - El del organismo, tal como se publica
 * @returns {{ municipio: string, vinculo: string }|null} A qué ayuntamiento está
 *   vinculado y cómo (ver VINCULO); null si a ninguno
 */
export function vinculoMunicipal(nombre) {
  for (const { vinculo, municipioDe } of DEDUCCIONES) {
    const municipio = municipioDe(nombre);
    if (municipio) return { municipio, vinculo };
  }
  return null;
}

/**
 * @param {string} nombre
 * @returns {string|null} El municipio cuyo ayuntamiento contrata con ese
 *   nombre; null si no es uno de sus órganos
 */
export function ayuntamientoDeOrgano(nombre) {
  const vinculo = vinculoMunicipal(nombre);
  return vinculo?.vinculo === VINCULO.ORGANO ? vinculo.municipio : null;
}
