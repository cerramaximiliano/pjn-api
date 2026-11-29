'use strict';
/**
 * Lectura de una constancia de ANSES («detalle del beneficio») campo por campo: qué se leyó, qué quedó dudoso y qué
 * falta, con el motivo. La usan el listado de beneficios en revisión y el detalle del caso (admin → Haber de caja).
 *
 * Funciones puras sobre el documento de `previsional-prpa`, su evaluación (`previsional-hc-evaluaciones`) y la revisión
 * manual (`previsional-hc-revisiones`). No leen ni escriben la base.
 */

const MOTIVOS = ['fad_no_leida', 'fecha_invalida', 'fecha_corregida', 'importe_corregido', 'sin_tiempos', 'tiempos_inconsistentes', 'filas_ocr', 'categorias_ocr', 'moratoria_no_capturada', 'calidad_ocr'];

const CLASES = {
  general: 'PBU/PC/PAP',
  moratoria: 'Con moratoria',
  pension: 'Pensión',
  invalidez: 'Retiro por invalidez',
  anticipada: 'Jubilación anticipada',
  edad_avanzada: 'Edad avanzada',
  otra: 'Otra',
  sin_leer: 'Sin leer',
};

const ETIQUETAS = {
  fad: 'Fecha de adquisición del derecho (FAD)',
  cese: 'Cese',
  solicitud: 'Solicitud',
  alta: 'Alta',
  acuerdo: 'Acuerdo',
  fechaInicialPago: 'Fecha inicial de pago',
  fallecimiento: 'Fallecimiento del causante',
  tipoPrestacion: 'Tipo de prestación',
  moratoria: 'Moratoria',
  tiempos: 'Tiempos de servicio',
  W: 'W (promedio de remuneraciones)',
  sumatoriaDep: 'Sumatoria de remuneraciones',
  periodoDep: 'Período del promedio',
  R: 'R (renta de autónomos)',
  sumatoriaAut: 'Sumatoria de autónomos',
  ingresoBase: 'Ingreso base',
  PBU: 'PBU',
  PC: 'PC',
  PAP: 'PAP',
  totalMensual: 'Total del mensual',
  filas: 'Filas de remuneraciones',
  categorias: 'Categorías de autónomos',
  conceptos: 'Conceptos liquidados',
};

const TRAMOS = [['antes', 'antes de 7/1994'], ['despues', 'desde 7/1994']];
const TIPOS_SERVICIO = [['dep', 'dependencia'], ['aut', 'autónomo'], ['sim', 'simultáneos']];

/** Fecha del PRPA (Date, AAAA-MM-DD o DD/MM/AAAA) a AAAA-MM-DD; null si no hay o no se entiende. */
function isoDia(v) {
  if (v === null || v === undefined || v === '') return null;
  if (v instanceof Date) return Number.isNaN(v.getTime()) ? null : v.toISOString().slice(0, 10);
  const t = String(v);
  let m = /^(\d{4}-\d{2}-\d{2})/.exec(t);
  if (m) return m[1];
  m = /(\d{2})\/(\d{2})\/(\d{4})/.exec(t);
  return m ? `${m[3]}-${m[2]}-${m[1]}` : null;
}

const positivo = (v) => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : null);
const sinAcentos = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
const mesesDe = (t) => (t ? (Number(t.a) || 0) * 12 + (Number(t.m) || 0) + (Number(t.d) || 0) / 30 : 0);
const amdTexto = (t) => (t ? `${Number(t.a) || 0}a ${Number(t.m) || 0}m ${Number(t.d) || 0}d` : null);

/**
 * Clase de prestación a partir del rótulo impreso (el OCR lo degrada: «PRU/PC/PAP», «PBO/PC/PAR»…).
 * @returns {keyof CLASES}
 */
function clasePrestacion(tipo, moratoria = false) {
  const t = sinAcentos(tipo).toUpperCase().replace(/\s+/g, ' ').trim();
  if (!t) return moratoria ? 'moratoria' : 'sin_leer';
  if (/PENSI/.test(t)) return 'pension';
  if (/INVALID|RETIRO|\bR\.? ?T\.? ?I\b/.test(t)) return 'invalidez';
  if (/ANTICIP/.test(t)) return 'anticipada';
  if (/EDAD ?AVANZ/.test(t)) return 'edad_avanzada';
  if (moratoria || /MORAT/.test(t)) return 'moratoria';
  if (/P[A-Z]{1,3} ?[\/\-] ?P[A-Z] ?[\/\-] ?P[A-Z]{1,3}/.test(t) || /JUBILAC/.test(t) || /^P\.?B\.?U\b/.test(t)) return 'general';
  return 'otra';
}

/** Prestación del art. 97 (retiro por invalidez o pensión directa): el haber sale del ingreso base. */
function esArt97(tipo) {
  const t = sinAcentos(tipo).toUpperCase();
  return /INVALID|RETIRO/.test(t) || /PENSI\w* DIRECTA/.test(t);
}

/**
 * Diagnóstico de la lectura.
 *
 * @param {object} prpa        documento de previsional-prpa (puede venir sin `prpa` ni `categoriasAutonomo`: el listado
 *                             lo arma con una proyección liviana y entonces las filas salen de los controles)
 * @param {object} [evaluacion] documento de previsional-hc-evaluaciones
 * @param {object} [revision]   documento de previsional-hc-revisiones
 * @returns {{campos: object[], bloques: object, resumen: object, faltan: string[], dudosos: string[]}}
 *   campo = { grupo, clave, etiqueta, valor, estado: 'leido'|'dudoso'|'falta'|'corregido'|'no_aplica', motivo?, requerido?, leido? }
 *   `faltan` y `dudosos` son claves cortas (las de ETIQUETAS) para filtrar el listado.
 */
function diagnosticoLectura(prpa, evaluacion, revision, hoy = new Date()) {
  const d = prpa || {};
  const ev = evaluacion || {};
  const h = d.hoja || {};
  const imp = d.impresos || h.impresos || {};
  const ctl = (d.calidad && d.calidad.controles) || {};
  const adv = ((d.calidad && d.calidad.advertencias) || []).map(String);
  const motivos = (ev.revision && ev.revision.motivos) || [];
  const causas = ev.causas || [];
  const comp = ev.componentes || {};
  const tipo = String(d.tipoPrestacion || h.tipoPrestacion || '').trim();
  const moratoria = !!(d.moratoria || h.moratoria);
  const pension = /pensi/i.test(tipo) || !!ev.pension;
  const art97 = esArt97(tipo);
  const anioHoy = hoy.getUTCFullYear();
  const campos = [];
  const add = (grupo, clave, valor, estado, extra = {}) => { const c = { grupo, clave, etiqueta: extra.etiqueta || ETIQUETAS[clave] || clave, valor: valor === undefined ? null : valor, estado, ...extra }; campos.push(c); return c; };

  // ── fechas ────────────────────────────────────────────────────────────────────────────────────────────────────
  const F = { ...(h.fechas || {}), ...Object.fromEntries(Object.entries(d.fechas || {}).filter(([, v]) => v)) };
  const corrFecha = new Map((ev.correccionesFecha || []).filter((c) => /^fecha\./.test(c.campo)).map((c) => [c.campo.slice(6), c]));
  const clavesFecha = ['fad', 'cese', 'solicitud', 'alta', 'acuerdo', 'fechaInicialPago', ...(pension || F.fallecimiento ? ['fallecimiento'] : [])];
  for (const k of clavesFecha) {
    const v = isoDia(F[k]);
    const requerido = k === 'fad';
    if (!v) {
      const motivo = k === 'fad' ? (motivos.includes('fad_no_leida') || causas.some((c) => /sin FAD|sin fecha de fallecimiento/.test(c)) ? 'el evaluador no puede correr sin esta fecha' : 'no se leyó') : 'no se leyó';
      add('fechas', k, null, 'falta', { motivo, requerido });
      continue;
    }
    const anio = Number(v.slice(0, 4));
    const cf = corrFecha.get(k);
    let estado = 'leido'; let motivo;
    if (cf) { estado = 'dudoso'; motivo = cf.corregido ? `año mal leído (${cf.leido}): el evaluador lo toma como ${cf.corregido}` : `fecha imposible (${cf.leido}): queda fuera del cálculo`; }
    else if (anio < 1900 || anio > anioHoy + 1 || v > hoy.toISOString().slice(0, 10)) { estado = 'dudoso'; motivo = 'fecha imposible o futura'; }
    else if (k === 'fad' && v < '1994-07') { estado = 'dudoso'; motivo = 'anterior a 7/1994 (fuera de la ley 24.241): probablemente mal leída'; }
    add('fechas', k, v, estado, { motivo, requerido });
  }
  if (causas.includes('FAD leída imposible')) { const c = campos.find((x) => x.clave === 'fad'); if (c && c.estado === 'leido') { c.estado = 'dudoso'; c.motivo = 'FAD leída imposible'; } }

  // ── prestación ────────────────────────────────────────────────────────────────────────────────────────────────
  add('prestacion', 'tipoPrestacion', tipo || null, tipo ? (clasePrestacion(tipo) === 'otra' ? 'dudoso' : 'leido') : 'falta', { motivo: tipo ? (clasePrestacion(tipo) === 'otra' ? 'rótulo que no corresponde a una prestación conocida' : undefined) : 'no se leyó la cabecera', clase: clasePrestacion(tipo, moratoria) });
  add('prestacion', 'moratoria', moratoria, motivos.includes('moratoria_no_capturada') ? 'dudoso' : 'leido', { motivo: motivos.includes('moratoria_no_capturada') ? 'el resultado indica una moratoria que la lectura no capturó' : undefined });

  // ── tiempos de servicio ───────────────────────────────────────────────────────────────────────────────────────
  const tom = (d.tiempos && d.tiempos.tomado) || (h.tiempos && h.tiempos.tomado) || null;
  const inf = (d.tiempos && d.tiempos.informado) || (h.tiempos && h.tiempos.informado) || null;
  const sumaTramos = (t) => TRAMOS.reduce((s, [tr]) => s + TIPOS_SERVICIO.reduce((x, [k]) => x + mesesDe(t && t[tr] && t[tr][k]), 0), 0);
  const tomVacio = !tom || (sumaTramos(tom) === 0 && mesesDe(tom.total) === 0);
  const infVacio = !inf || (sumaTramos(inf) === 0 && mesesDe(inf.total) === 0);
  const t = tomVacio && !infVacio ? inf : tom;
  if (tomVacio && infVacio) {
    add('tiempos', 'tiempos.total', null, 'falta', { etiqueta: 'Total de servicios', motivo: 'no se leyó el cuadro de tiempos de servicio', requerido: true });
  } else {
    const deInformado = tomVacio && !infVacio;
    for (const [tr, trTxt] of TRAMOS) for (const [k, kTxt] of TIPOS_SERVICIO) {
      const x = t[tr] && t[tr][k];
      const imposible = mesesDe(x) > 60 * 12;
      add('tiempos', `tiempos.${tr}.${k}`, amdTexto(x) || '0a 0m 0d', imposible ? 'dudoso' : deInformado ? 'dudoso' : 'leido', { etiqueta: `Servicios en ${kTxt}, ${trTxt}`, motivo: imposible ? 'más de 60 años en un tramo' : deInformado ? 'el tiempo tomado no se leyó: es el informado' : undefined });
    }
    const total = mesesDe(t.total); const suma = sumaTramos(t);
    let estado = 'leido'; let motivo;
    if (!(total > 0)) { estado = 'falta'; motivo = 'no se leyó el total'; }
    else if (Math.abs(suma - total) > 1) { estado = 'dudoso'; motivo = `la suma de los tramos (${Math.floor(suma / 12)}a ${Math.round(suma % 12)}m) no da el total`; }
    else if (deInformado) { estado = 'dudoso'; motivo = 'el tiempo tomado no se leyó: es el informado'; }
    if (estado === 'leido' && motivos.includes('tiempos_inconsistentes')) { estado = 'dudoso'; motivo = 'el evaluador encontró los tiempos inconsistentes con el resultado'; }
    add('tiempos', 'tiempos.total', total > 0 ? amdTexto(t.total) : null, estado, { etiqueta: 'Total de servicios', motivo, requerido: true });
  }

  // ── filas de remuneraciones y categorías de autónomos (bloques) ───────────────────────────────────────────────
  const filasDoc = Array.isArray(d.prpa) ? d.prpa : null;
  const catsDoc = Array.isArray(d.categoriasAutonomo) ? d.categoriasAutonomo : null;
  const det = (ev.revision && ev.revision.detalle) || {};
  const cf = ctl.filas || {}; const sd = ctl.sumaDep || {}; const sa = ctl.sumaAut || {};
  const nFilas = filasDoc ? filasDoc.length : (cf.leidas ?? det.filasLeidas ?? (d.calidad && d.calidad.filas) ?? null);
  const nCats = catsDoc ? catsDoc.length : (sa.filas ?? null);
  const hayAut = (nCats || 0) > 0 || positivo(imp.R) || positivo(imp.sumatoriaAut);
  const hayDep = (nFilas || 0) > 0 || positivo(imp.W) || positivo(imp.sumatoriaDep);
  const cuenta = (rx) => { const a = adv.find((x) => rx.test(x)); return a ? Number((a.match(/:(\d+)/) || [])[1]) || 0 : 0; };
  const filas = {
    leidas: nFilas, esperadas: cf.esperadas ?? det.filasEsperadas ?? null,
    huecos: cf.huecos || [],
    dudosas: filasDoc ? filasDoc.filter((f) => f.dudosa).map((f) => String(f.periodo || '').slice(0, 7)) : [],
    nDudosas: filasDoc ? filasDoc.filter((f) => f.dudosa).length : (det.dudosas ?? cuenta(/^filas_dudosas/)),
    sinActualizado: sd.filasSinValor ?? cuenta(/^filas_sin_actualizado/),
    fueraDelPeriodo: cf.fueraDelPeriodo ?? cuenta(/^filas_fuera_del_periodo/),
    fechasInconsistentes: (ctl.fechas && ctl.fechas.inconsistentes) || cuenta(/^filas_con_fechas_inconsistentes/),
    suma: sd.suma ?? null, sumaImpresa: sd.impreso ?? positivo(imp.sumatoriaDep), diferencia: sd.diferencia ?? det.difSumaDep ?? null, sumaCierra: sd.ok ?? null,
    estado: 'leido', motivos: [],
  };
  if (!(nFilas > 0)) { filas.estado = hayAut && !positivo(imp.W) && !positivo(imp.sumatoriaDep) ? 'no_aplica' : 'falta'; if (filas.estado === 'falta') filas.motivos.push('no se leyó ninguna fila de remuneraciones'); }
  else {
    if (sd.ok === false) filas.motivos.push(`la suma de las filas no da la sumatoria impresa (diferencia ${redondear(filas.diferencia)})`);
    if (filas.huecos.length) filas.motivos.push(`${filas.huecos.length} meses del período sin fila`);
    else if (filas.esperadas && nFilas < filas.esperadas) filas.motivos.push(`se leyeron ${nFilas} de ${filas.esperadas} filas`);
    if (filas.nDudosas) filas.motivos.push(`${filas.nDudosas} filas dudosas`);
    if (filas.sinActualizado) filas.motivos.push(`${filas.sinActualizado} filas sin el importe actualizado`);
    if (filas.fueraDelPeriodo) filas.motivos.push(`${filas.fueraDelPeriodo} filas fuera del período del promedio`);
    if (filas.fechasInconsistentes) filas.motivos.push(`${filas.fechasInconsistentes} filas con fechas inconsistentes`);
    if (motivos.includes('importe_corregido')) filas.motivos.push('importes corregidos con el actualizado impreso');
    if (motivos.includes('filas_ocr') && !filas.motivos.length) filas.motivos.push('el evaluador encontró las filas leídas incompletas');
    if (filas.motivos.length) filas.estado = 'dudoso';
  }
  const categorias = {
    leidas: nCats,
    nDudosas: catsDoc ? catsDoc.filter((c) => c.dudosa).length : cuenta(/^categorias_dudosas/),
    sinCategoria: catsDoc ? catsDoc.filter((c) => !(c.categoria || c.cat)).length : null,
    sinPeriodo: catsDoc ? catsDoc.filter((c) => !c.desde || (!c.hasta && !(Number(c.meses) > 0))).length : null,
    suma: sa.suma ?? null, sumaImpresa: sa.impreso ?? positivo(imp.sumatoriaAut), diferencia: sa.diferencia ?? null, sumaCierra: sa.ok ?? null,
    estado: 'leido', motivos: [],
  };
  if (!(nCats > 0)) { categorias.estado = hayAut ? 'falta' : 'no_aplica'; if (categorias.estado === 'falta') categorias.motivos.push('hay renta o sumatoria de autónomos impresa pero no se leyó la tabla de categorías'); }
  else {
    if (sa.ok === false) categorias.motivos.push(`la suma de las categorías no da la sumatoria impresa (diferencia ${redondear(categorias.diferencia)})`);
    if (categorias.nDudosas) categorias.motivos.push(`${categorias.nDudosas} categorías dudosas`);
    if (categorias.sinCategoria) categorias.motivos.push(`${categorias.sinCategoria} renglones sin la letra de la categoría`);
    if (categorias.sinPeriodo) categorias.motivos.push(`${categorias.sinPeriodo} renglones sin período`);
    if (motivos.includes('categorias_ocr') && !categorias.motivos.length) categorias.motivos.push('el evaluador encontró las categorías incompletas o inferidas de la renta');
    if (categorias.motivos.length) categorias.estado = 'dudoso';
  }

  // ── importes impresos ─────────────────────────────────────────────────────────────────────────────────────────
  const inferido = (k) => adv.includes(`concepto_inferido:${k}`);
  const impreso = (clave, { aplica = true, requerido = false, control = null } = {}) => {
    const v = positivo(imp[clave]);
    if (!v) return add('impresos', clave, null, aplica ? 'falta' : 'no_aplica', { motivo: aplica ? (imp[clave] === 0 ? 'se leyó cero' : 'no se leyó') : undefined, requerido: aplica && requerido });
    let estado = 'leido'; let motivo;
    if (control) { estado = 'dudoso'; motivo = control; }
    return add('impresos', clave, v, estado, { motivo, requerido });
  };
  impreso('sumatoriaDep', { aplica: hayDep, requerido: true });
  const per = imp.periodoDep || {};
  add('impresos', 'periodoDep', per.desde && per.hasta ? `${String(per.desde).slice(0, 7)} a ${String(per.hasta).slice(0, 7)}` : null, per.desde && per.hasta ? 'leido' : hayDep ? 'falta' : 'no_aplica', { motivo: per.desde && per.hasta ? undefined : hayDep ? 'no se leyó el período (Dde/Hasta)' : undefined });
  impreso('W', { aplica: hayDep, requerido: true, control: ctl.W && ctl.W.ok === false ? `no coincide con la sumatoria ÷ ${ctl.W.divisor ?? '120'} (${redondear(ctl.W.calculado)})` : null });
  impreso('sumatoriaAut', { aplica: !!hayAut });
  impreso('R', { aplica: !!hayAut, control: ctl.R && ctl.R.ok === false ? `no coincide con la renta de las categorías leídas (${redondear(ctl.R.calculado)})` : null });
  impreso('ingresoBase', { aplica: art97 || !!positivo(imp.ingresoBase), requerido: art97 });
  for (const k of ['PBU', 'PC', 'PAP']) impreso(k, { requerido: true, control: inferido(k) ? 'importe inferido del total del mensual, no leído' : null });
  impreso('totalMensual', { control: ctl.mensual && ctl.mensual.ok === false ? `la suma de los conceptos (${redondear(ctl.mensual.calculado)}) no da el total impreso` : null });
  // lo que el evaluador dejó como insumo en cada componente
  const aCampo = { sumatoria: 'sumatoriaDep', W: 'W', R: 'R', ingresoBase: 'ingresoBase', PBU: 'PBU', PC: 'PC', PAP: 'PAP' };
  for (const [k, clave] of Object.entries(aCampo)) {
    const c = comp[k]; const campo = campos.find((x) => x.clave === clave);
    if (!c || c.estado !== 'insumo' || !campo) continue;
    campo.evaluador = c.nota || 'el evaluador lo dejó a revisión';
    // solo cuando la nota dice que el importe impreso está mal leído; si el problema es de las filas o de los tiempos, el
    // importe queda como leído y la nota se muestra al lado
    if (campo.estado === 'leido' && /^(?:[\wÁ-ú.]+ )?(?:importe )?impres[ao] (?:mal le[ií]d|imposible)/i.test(c.nota || '')) { campo.estado = 'dudoso'; campo.motivo = c.nota; }
  }
  for (const k of ['W', 'PC', 'PAP', 'PBU']) if (causas.some((c) => new RegExp(`^${k} (impres[ao]|le[ií]da) (imposible|mal le[ií]d)`).test(c))) { const campo = campos.find((x) => x.clave === k); if (campo && campo.estado === 'leido') { campo.estado = 'dudoso'; campo.motivo = causas.find((c) => c.startsWith(`${k} `)); } }

  // ── conceptos liquidados ──────────────────────────────────────────────────────────────────────────────────────
  const conceptos = {};
  for (const k of ['mensual', 'retroactivo']) {
    const c = ctl[k] || {}; const lista = (h.conceptos && h.conceptos[k]) || null;
    const n = lista ? lista.length : (c.conceptos ?? null);
    conceptos[k] = { n, calculado: c.calculado ?? null, impreso: c.impreso ?? null, cierra: c.ok ?? null, estado: !(n > 0) ? 'falta' : c.ok === false ? 'dudoso' : 'leido', motivo: !(n > 0) ? 'no se leyeron conceptos' : c.ok === false ? 'la suma de los conceptos no da el total impreso' : undefined };
  }

  // ── correcciones del revisor: lo corregido deja de estar pendiente ────────────────────────────────────────────
  const cr = revision && revision.estado === 'corregida' && revision.correcciones ? revision.correcciones : null;
  if (cr) {
    const corregir = (clave, valor) => { const c = campos.find((x) => x.clave === clave); if (!c || valor === undefined || valor === null || valor === '') return; c.leido = c.valor; c.valor = valor; c.estado = 'corregido'; c.motivo = undefined; };
    for (const [k, v] of Object.entries(cr.fechas || {})) corregir(k, v);
    for (const [k, v] of Object.entries(cr.impresos || {})) corregir(k, v);
    if (cr.periodoDep) corregir('periodoDep', `${cr.periodoDep.desde} a ${cr.periodoDep.hasta}`);
    if (cr.tipoPrestacion) corregir('tipoPrestacion', cr.tipoPrestacion);
    if (typeof cr.moratoria === 'boolean') { const c = campos.find((x) => x.clave === 'moratoria'); c.leido = c.valor; c.valor = cr.moratoria; c.estado = 'corregido'; c.motivo = undefined; }
    if (cr.tiempos) {
      for (const [tr] of TRAMOS) for (const [k] of TIPOS_SERVICIO) corregir(`tiempos.${tr}.${k}`, amdTexto(cr.tiempos[tr] && cr.tiempos[tr][k]) || '0a 0m 0d');
      corregir('tiempos.total', amdTexto(cr.tiempos.total));
    }
    if (Array.isArray(cr.filas) && cr.filas.length) Object.assign(filas, { estado: 'corregido', motivos: [], corregidas: cr.filas.length });
    if (Array.isArray(cr.categorias) && cr.categorias.length) Object.assign(categorias, { estado: 'corregido', motivos: [], corregidas: cr.categorias.length });
  }

  // ── resumen ───────────────────────────────────────────────────────────────────────────────────────────────────
  const corta = (clave) => (clave.startsWith('tiempos.') ? 'tiempos' : clave);
  const estados = [...campos.map((c) => [corta(c.clave), c.estado]), ['filas', filas.estado], ['categorias', categorias.estado], ['conceptos', conceptos.mensual.estado === 'leido' ? conceptos.retroactivo.estado === 'dudoso' ? 'dudoso' : 'leido' : conceptos.mensual.estado]];
  const de = (e) => [...new Set(estados.filter(([, x]) => x === e).map(([k]) => k))];
  const faltan = de('falta');
  const dudosos = de('dudoso').filter((k) => !faltan.includes(k));
  const resumen = { leidos: 0, dudosos: 0, faltan: 0, corregidos: 0 };
  for (const [, e] of estados) { if (e === 'leido') resumen.leidos++; else if (e === 'dudoso') resumen.dudosos++; else if (e === 'falta') resumen.faltan++; else if (e === 'corregido') resumen.corregidos++; }
  return { campos, bloques: { filas, categorias, conceptos }, resumen, faltan, dudosos };
}

function redondear(n) { return typeof n === 'number' && Number.isFinite(n) ? n.toLocaleString('es-AR', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : '—'; }

// ── listado ───────────────────────────────────────────────────────────────────────────────────────────────────────

const ORDENES = {
  expediente: (a, b) => (a.causaYear || 0) - (b.causaYear || 0) || (a.causaNumber || 0) - (b.causaNumber || 0),
  fad: (a, b) => String(a.fadMes || '').localeCompare(String(b.fadMes || '')),
  movFecha: (a, b) => String(a.movFecha || '').localeCompare(String(b.movFecha || '')),
  pendientes: (a, b) => (a.faltan.length - b.faltan.length) || (a.dudosos.length - b.dudosos.length) || (a.motivos.length - b.motivos.length),
  motivos: (a, b) => a.motivos.length - b.motivos.length,
  caratula: (a, b) => String(a.caratula || '￿').localeCompare(String(b.caratula || '￿'), 'es'),
};

/**
 * Filtra y ordena los ítems del índice de beneficios en revisión.
 * q: { alcance, motivo, clase, anio, fadAnio, falta, dudoso, revision, q, orden }
 */
function filtrarBeneficios(items, q = {}) {
  const alcance = q.alcance === 'constancias' ? 'constancias' : 'beneficios';
  let xs = alcance === 'beneficios' ? items.filter((x) => x.canonica) : items.slice();
  const base = xs;
  if (q.motivo === 'ninguno') xs = xs.filter((x) => !x.motivos.length);
  else if (q.motivo && MOTIVOS.includes(q.motivo)) xs = xs.filter((x) => x.motivos.includes(q.motivo));
  if (q.clase && CLASES[q.clase]) xs = xs.filter((x) => x.clase === q.clase);
  if (q.anio && /^\d{4}$/.test(String(q.anio))) xs = xs.filter((x) => x.causaYear === Number(q.anio));
  if (q.fadAnio === 'sin') xs = xs.filter((x) => !x.fadMes);
  else if (q.fadAnio && /^\d{4}$/.test(String(q.fadAnio))) xs = xs.filter((x) => String(x.fadMes || '').slice(0, 4) === String(q.fadAnio));
  if (q.falta && ETIQUETAS[q.falta]) xs = xs.filter((x) => x.faltan.includes(q.falta));
  if (q.dudoso && ETIQUETAS[q.dudoso]) xs = xs.filter((x) => x.dudosos.includes(q.dudoso));
  if (q.revision === 'sin_revisar') xs = xs.filter((x) => !x.revisionEstado || x.revisionEstado === 'pendiente');
  else if (q.revision === 'corregida') xs = xs.filter((x) => x.revisionEstado === 'corregida');
  if (q.carga === 'con') xs = xs.filter((x) => x.cargas > 0);
  const texto = sinAcentos(q.q).trim();
  if (texto) {
    const exp = /^(\d{1,7})\s*\/\s*(\d{2,4})$/.exec(texto);
    if (exp) { const n = Number(exp[1]); const a = Number(exp[2].length === 2 ? `20${exp[2]}` : exp[2]); xs = xs.filter((x) => x.causaNumber === n && x.causaYear === a); }
    else if (/^[0-9a-f]{24}$/.test(texto)) xs = xs.filter((x) => x._id === texto || x.causaId === texto);
    else if (/^\d+$/.test(texto)) xs = xs.filter((x) => String(x.causaNumber || '').startsWith(texto));
    else xs = xs.filter((x) => (x.caratulaNorm || '').includes(texto) || sinAcentos(x.tipoPrestacion).includes(texto));
  }
  const m = /^(-?)(\w+)$/.exec(String(q.orden || '-expediente')) || [];
  const cmp = ORDENES[m[2]] || ORDENES.expediente; const signo = m[1] === '-' ? -1 : 1;
  xs.sort((a, b) => signo * cmp(a, b) || (a._id < b._id ? -1 : a._id > b._id ? 1 : 0));
  return { docs: xs, base, alcance };
}

/**
 * Ítem del índice de beneficios en revisión: identificadores de la causa y de la constancia, motivos y qué falta.
 * @param {object} ev    evaluación (previsional-hc-evaluaciones)
 * @param {object} prpa  constancia (previsional-prpa, proyección liviana: sin filas ni OCR)
 * @param {{revision?: object, beneficio?: {copias: number}, enRegistro?: boolean, cargas?: {n: number, estado: string}}} ctx
 */
function itemBeneficio(ev, prpa, ctx = {}) {
  const p = prpa || {}; const h = p.hoja || {};
  const tipo = String(p.tipoPrestacion || h.tipoPrestacion || '').trim();
  const moratoria = !!(p.moratoria || h.moratoria || ev.moratoria);
  const dg = diagnosticoLectura(p, ev, ctx.revision);
  const paginas = Array.isArray(h.paginas) ? h.paginas : [];
  return {
    _id: String(ev._id), estado: ev.estado,
    causaId: p.causaId ? String(p.causaId) : null, causaNumber: p.causaNumber ?? null, causaYear: p.causaYear ?? ev.causaYear ?? null,
    fuero: p.fuero || 'CSS', juzgado: p.juzgado ?? null, secretaria: p.secretaria ?? null, caratula: null, caratulaNorm: '',
    tipoPrestacion: tipo || null, clase: clasePrestacion(tipo, moratoria), moratoria, pension: !!ev.pension,
    fadMes: ev.fadMes || (isoDia((p.fechas || {}).fad) || '').slice(0, 7) || null,
    motivos: (ev.revision && ev.revision.motivos) || [], causas: ev.causas || [],
    revisionEstado: (ctx.revision && ctx.revision.estado) || (ev.revision && ev.revision.estado) || null,
    faltan: dg.faltan, dudosos: dg.dudosos, lectura: dg.resumen,
    movFecha: isoDia(p.movFecha), movOrigen: p.movOrigen || null, hojaIdx: p.hojaIdx ?? ev.hojaIdx ?? null, paginas,
    url: p.url || null, docKey: p.docKey || ev.docKey || null,
    extraidoEn: p.extraidoEn || null, evaluadoEn: ev.evaluadoEn || null,
    // canónica del beneficio según el registro por causa; una constancia de una causa que el registro todavía no vio cuenta
    canonica: !!ctx.beneficio || ctx.enRegistro === false, copias: ctx.beneficio ? ctx.beneficio.copias || 1 : 1,
    cargas: ctx.cargas ? ctx.cargas.n : 0, cargaEstado: ctx.cargas ? ctx.cargas.estado : null,
  };
}

/** Conteos para los filtros (sobre el alcance, sin los demás filtros). */
function facetasBeneficios(items) {
  const f = { motivo: {}, clase: {}, anio: {}, fadAnio: {}, falta: {}, dudoso: {}, revision: {} };
  const inc = (o, k) => { o[k] = (o[k] || 0) + 1; };
  for (const x of items) {
    if (!x.motivos.length) inc(f.motivo, 'ninguno'); for (const m of x.motivos) inc(f.motivo, m);
    inc(f.clase, x.clase);
    if (x.causaYear) inc(f.anio, String(x.causaYear));
    inc(f.fadAnio, x.fadMes ? String(x.fadMes).slice(0, 4) : 'sin');
    for (const k of x.faltan) inc(f.falta, k);
    for (const k of x.dudosos) inc(f.dudoso, k);
    inc(f.revision, x.revisionEstado === 'corregida' ? 'corregida' : 'sin_revisar');
  }
  return f;
}

module.exports = { MOTIVOS, CLASES, ETIQUETAS, isoDia, sinAcentos, clasePrestacion, esArt97, diagnosticoLectura, itemBeneficio, filtrarBeneficios, facetasBeneficios };
