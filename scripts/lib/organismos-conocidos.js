/**
 * scripts/lib/organismos-conocidos.js
 *
 * Datos de organismos que el resolver de entidades (entity-resolver.js)
 * necesita conocer de antemano: tabla de organismos con su nombre canónico y
 * sus variantes, y reglas de reescritura de nombres.
 */

/**
 * Organismos conocidos: clave semántica → { nombre_canonico, aliases[] }.
 * Prevalecen sobre las entradas guardadas en el registro (ver
 * mezclarOrganismos en entity-resolver.js). Cuando se cambia el nombre
 * canónico de una entrada, el anterior va en sus aliases para que los
 * contratos que aún lo llevan se unifiquen.
 * @type {Record<string, { nombre_canonico: string, aliases: string[] }>}
 */
export const ORGANISMOS_CONOCIDOS = {
  consejeria_sanidad: {
    nombre_canonico: 'Consejería de Sanidad',
    aliases: [
      'Consejeria de Sanidad',
      'CONSEJERÍA DE SANIDAD',
      'Consejería de Sanidad de la Comunidad de Madrid',
      'Consejería de Sanidad Comunidad de Madrid',
      'Consejería de Sanidad, Secretaría General Técnica',
      'Comunidad de Madrid, Consejería de Sanidad, Hospital General Universitario Gregorio Marañón',
    ],
  },
  consejeria_educacion: {
    nombre_canonico: 'Consejería de Educación, Ciencia y Universidades',
    aliases: [
      'Consejeria de Educación, Ciencia y Universidades',
      'CONSEJERÍA DE EDUCACIÓN, CIENCIA Y UNIVERSIDADES',
      'Consejería de Educación y Juventud',
      'Consejeria de Educacion',
      'Consejería de Educación, Juventud y Deporte de la Comunidad de Madrid, Dirección General de Infraestructuras y Servicios',
      'Consejería de Educación, Juventud y Deporte de la Comunidad de Madrid. Dirección General de Infraestructuras y Servicios',
      'Consejería de Educación, Juventud y Deporte, Secretaría General Técnica',
    ],
  },
  consejeria_transportes: {
    nombre_canonico: 'Consejería de Vivienda, Transportes e Infraestructuras',
    aliases: [
      'Consejería de Transportes, Vivienda e Infraestructuras',
      'Consejeria de Transportes, Movilidad e Infraestructuras',
      'CONSEJERÍA DE TRANSPORTES, MOVILIDAD E INFRAESTRUCTURAS',
      'Consejería de Transportes e Infraestructuras',
      'Consejería de Transportes, Movilidad e Infraestructuras',
      'Consejería de Transportes, Vivienda e Infraestrestructuras',
    ],
  },
  consejeria_hacienda: {
    nombre_canonico: 'Consejería de Hacienda y Función Pública',
    aliases: [
      'Consejeria de Hacienda y Función Pública',
      'CONSEJERÍA DE HACIENDA Y FUNCIÓN PÚBLICA',
      'Consejería de Hacienda',
    ],
  },
  consejeria_medio_ambiente: {
    nombre_canonico: 'Consejería de Medio Ambiente, Agricultura e Interior',
    aliases: [
      'Consejeria de Medio Ambiente, Agricultura e Interior',
      'CONSEJERÍA DE MEDIO AMBIENTE, AGRICULTURA E INTERIOR',
      'Consejería de Medio Ambiente y Ordenación del Territorio',
      'Comunidad de Madrid, Consejería de Medio Ambiente, Administración Local y Ordenación del Territorio',
    ],
  },
  consejeria_presidencia: {
    nombre_canonico: 'Consejería de Presidencia, Justicia y Portavocía del Gobierno',
    aliases: [
      'Consejeria de Presidencia, Justicia y Administración Local',
      'CONSEJERÍA DE PRESIDENCIA, JUSTICIA Y ADMINISTRACIÓN LOCAL',
      'Consejería de Presidencia, Justicia y Administración Local',
      'Consejería de Presidencia, Justicia y Portavocía del Gobierno',
      'Comunidad de Madrid, Consejería de Presidencia, Justicia y Portavocía del Gobierno',
      'Comunidad de Madrid-Consejería de Presidencia, Justicia y Portavocía del Gobierno',
    ],
  },
  consejeria_economia: {
    nombre_canonico: 'Consejería de Economía, Hacienda y Empleo',
    aliases: [
      'Consejeria de Economía, Hacienda y Empleo',
      'CONSEJERÍA DE ECONOMÍA, HACIENDA Y EMPLEO',
      'Consejería de Economía, Empleo y Hacienda',
    ],
  },
  consejeria_politicas_sociales: {
    nombre_canonico: 'Consejería de Políticas Sociales y Familia',
    aliases: [
      'Consejería de Políticas Sociales y Familia',
    ],
  },
  canal_isabel_ii: {
    nombre_canonico: 'Canal de Isabel II',
    aliases: [
      'Canal de Isabel II, S.A.',
      'Canal de Isabel II SA',
      'CANAL DE ISABEL II',
      'Canal Isabel II',
    ],
  },
  amas: {
    nombre_canonico: 'Agencia Madrileña de Atención Social',
    aliases: [
      'Agencia Madrileña de Atención Social (AMAS)',
      'AGENCIA MADRILEÑA DE ATENCIÓN SOCIAL',
    ],
  },
  adif_alta_velocidad: {
    nombre_canonico: 'Adif, Alta Velocidad',
    aliases: [
      'ADI, Alta Velocidad',
      'ADIF-Alta Velocidad',
      'Administrador de Infraestructuras Ferroviarias',
      'Entidad Pública Empresarial Administrador de Infraestructuras Ferroviarias',
    ],
  },
  agencia_vivienda_social: {
    nombre_canonico: 'Agencia de Vivienda Social de la Comunidad de Madrid',
    aliases: [
      'Agencia de Vivienda Social',
    ],
  },
  agencia_digital: {
    nombre_canonico: 'Agencia para la Administración Digital de la Comunidad de Madrid',
    aliases: [
      'Agencia para la Administración Digital de la CM',
    ],
  },
  sermas: {
    nombre_canonico: 'Servicio Madrileño de Salud',
    aliases: [
      'Servicio Madrileño de Salud, Consejería de Sanidad',
      'Servicio Madrileño de la Salud, Hospital Universitario Ramón y Cajal',
      'Servicio Madrileño de Salud, Subdirección General de Contratación y Compras de Medicamentos y Productos Sanitarios, Servicio de Contratación Administrativa',
    ],
  },
  hospital_12_octubre: {
    nombre_canonico: 'Hospital Universitario 12 de Octubre',
    aliases: [
      'Servicio Madrileño de Salud, Hospital Universitario 12 de Octubre',
      'Servicio Madrileño de Salud — Hospital Universitario «12 de Octubre»',
      'Servicio Madrileño de Salud, Hospital Universitario, 12 de Octubre',
    ],
  },
  hospital_cruz_roja: {
    nombre_canonico: 'Servicio Madrileño de Salud, Hospital Central de la Cruz Roja San José y Santa Adela',
    aliases: [
      'Hospital Central de la Cruz Roja San José y Santa Adela',
      'Servicio Madrileño de Salud, Hospital Central de la Cruz Roja «San José y Santa Adela»',
    ],
  },
  hospital_puerta_hierro: {
    nombre_canonico: 'Hospital Universitario Puerta de Hierro Majadahonda',
    aliases: [
      'Hospital Universitario Puerta de Hierro de Majadahonda',
      'Hospital Universitario Puerta de Hierro de Majadahonda, Madrid',
    ],
  },
  hospital_principe_asturias: {
    nombre_canonico: 'Hospital Universitario Príncipe de Asturias',
    aliases: [
      'Servicio Madrileño de Salud, Hospital Universitario Príncipe de Asturias',
    ],
  },
  hospital_infanta_leonor: {
    nombre_canonico: 'Hospital Universitario Infanta Leonor',
    aliases: [
      'Hospital Infanta Leonor',
    ],
  },
  hospital_rodriguez_lafora: {
    nombre_canonico: 'Hospital Universitario Dr. Rodríguez Lafora',
    aliases: [
      'Hospital Dr. Rodríguez Lafora',
      'Hospital Universitario Dr. Rodriguez Lafora',
    ],
  },
  hospital_fuenlabrada: {
    nombre_canonico: 'Hospital Universitario de Fuenlabrada',
    aliases: [
      'Ente Público Hospital Universitario de Fuenlabrada',
    ],
  },
  // El canónico elegido cae en la categoría «entes_cam» (la forma con
  // «Organismo Autónomo … de Madrid» se clasificaba como Ayuntamiento de Madrid).
  consorcio_transportes: {
    nombre_canonico: 'Consorcio Regional de Transportes de Madrid',
    aliases: [
      'Organismo Autónomo Consorcio Regional de Transportes Regulares de Madrid.',
    ],
  },
  madrid_destino: {
    nombre_canonico: 'Madrid Destino Cultura Turismo y Negocio, S.A.',
    aliases: [
      'EM Madrid Destino Cultura Turismo y Negocio, S.A.',
      'EM Madrid Destino Cultura, Turismo y Negocio, S.A.',
    ],
  },
  bocm: {
    nombre_canonico: 'Organismo Autónomo Mercantil Boletín Oficial de la Comunidad de Madrid',
    aliases: [
      'Organismo autónomo Boletín Oficial de la Comunidad de Madrid',
    ],
  },
  // El canónico elegido («Consejero Delegado …») cae en «empresas_municipales»;
  // la forma «Consejería Delegada …» se clasificaba como consejería de la CAM.
  limpieza_getafe: {
    nombre_canonico: 'Consejero Delegado del Consejo de Administración de Limpieza y Medio Ambiente de Getafe, Sociedad Anónima Municipal',
    aliases: [
      'Consejería Delegada del Consejo de Administración de Limpieza y Medio Ambiente de Getafe, Sociedad Anónima Municipal',
    ],
  },
  emsv_boadilla: {
    nombre_canonico: 'Gerencia de la Empresa Municipal del Suelo y Vivienda de Boadilla del Monte S.A.U.',
    aliases: [
      'Gerencia de la Empresa Municipal del Suelo y Vivienda de Boadilla del Monte MP SA',
    ],
  },
  distrito_centro: {
    nombre_canonico: 'Distrito Centro',
    aliases: [
      'Distrito de Centro',
      'Ayuntamiento de Madrid — Distrito de Centro',
      'Ayuntamiento de Madrid, Distrito de Centro',
    ],
  },
  renfe_viajeros: {
    nombre_canonico: 'Renfe Viajeros',
    aliases: [
      'Renfe viajeros',
      'Renfe Viajeros Sociedad Mercantil Estatal, S.A. — Gerencia de Área de Control de Gestión y Compras',
      'Renfe Viajeros, S.A., Gerencia de Área de Control de Gestión y Compras',
    ],
  },
  renfe_operadora: {
    nombre_canonico: 'Renfe Operadora',
    aliases: [
      'Renfe, Operadora',
      'Renfe Operadora, DG Económico-Financiera, Gerencia de Área de Compras y Patrimonio',
      'Renfe Operadora, Dirección General Económico-Financiera, Gerencia de Área de Compras y Patrimonio',
      'RENFE Operadora, D.G. Económico- Financiera, Gerencia de Área de Compras y Patrimonio',
    ],
  },
  renfe_fabricacion: {
    nombre_canonico: 'Renfe Fabricación y Mantenimiento',
    aliases: [
      'Renfe, Fabricación y Mantenimiento, S.A.',
      'Renfe Fabricación y Mantenimiento, S.A. — G. Área de Control de Gestión y Compras',
    ],
  },
  senado: {
    nombre_canonico: 'Senado de España',
    aliases: [
      'Senado',
    ],
  },
  tesoreria_ss: {
    nombre_canonico: 'Tesorería General de la Seguridad Social',
    aliases: [
      'Tesoreria General de la Seguridad Social',
      'Tesorería General de la Seguridad Social, Gerencia de Informática de la Seguridad Social',
    ],
  },
  ayto_madrid_regimen: {
    nombre_canonico: 'Ayuntamiento de Madrid, Servicio de Régimen Administrativo y Económico de la Gerencia de la Ciudad',
    aliases: [
      'Ayuntamiento de Madrid, Servicio de Regimen Administrativo y Económico de la Gerencia de la Ciudad',
    ],
  },
  ayto_madrid_economia: {
    nombre_canonico: 'Ayuntamiento de Madrid, Área de Gobierno de Economía y Hacienda',
    aliases: [
      'Ayuntamiento de Madrid, Área de Gobierno se Economía y Hacienda',
      'Ayuntamiento de Madrid, Área de Gobierno de Economía y Hacienda, Secretaria General Técnica, Servicio de Contratación',
      'Ayuntamiento de Madrid, Área de Gobierno de Economía y Hacienda, Secretaria General Técnica; Servicio de Contratación',
    ],
  },
  ayto_madrid_cultura: {
    nombre_canonico: 'Ayuntamiento de Madrid, Área de Gobierno de Cultura y Deportes',
    aliases: [
      'Ayuntamiento de Madrid, Área se Gobierno de Cultura y Deportes',
      'Ayuntamiento de Madrid — Área de Gobierno de Cultura y Deportes',
    ],
  },
  ayto_madrid_salud_seguridad: {
    nombre_canonico: 'Ayuntamiento de Madrid, Área de Gobierno de Salud, Seguridad y Emergencias',
    aliases: [
      'Ayuntamiento de Madrid, Área de Gobierno de Salud, Seguridad y Emergencias, Servicio de Contratación',
    ],
  },
  mercamadrid: {
    nombre_canonico: 'Mercados Centrales de Abastecimiento de Madrid S.A. (MERCAMADRID)',
    aliases: [
      'Comisión Ejecutiva de Consejeros de Mercados Centrales de Abastecimiento de Madrid S.A. (MERCAMADRID S.A.)',
      'Consejo de Administración de Mercados Centrales de Abastecimiento de Madrid S.A. (MERCAMADRID S.A.)',
      'Dirección General de Mercados Centrales de Abastecimiento de Madrid S.A. (MERCAMADRID S.A.)',
    ],
  },
};

/**
 * Reglas que reescriben un nombre de organismo antes de buscarlo en el
 * registro. Se aplican en orden.
 * @type {ReadonlyArray<{ descripcion: string, patron: RegExp, reemplazo: string }>}
 */
export const REGLAS_ORGANISMO = Object.freeze([
  {
    descripcion: 'Distrito de Madrid publicado con el prefijo «Ayuntamiento de Madrid»',
    patron: /^Ayuntamiento de Madrid\s*[,—–-]\s*(?:Junta Municipal (?:del )?)?(Distrito de .+)$/i,
    reemplazo: '$1',
  },
]);
