'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const { clasePrestacion, diagnosticoLectura, itemBeneficio, filtrarBeneficios, facetasBeneficios, isoDia } = require('../src/utils/hcLectura');

const HOY = new Date('2026-11-29T12:00:00Z');
const T = (a, m = 0, d = 0) => ({ a, m, d });
const campo = (dg, clave) => dg.campos.find((c) => c.clave === clave);

// constancia sintética bien leída (sin datos de causas reales)
function limpia() {
  return {
    _id: 'a'.repeat(24), fuente: 'detalleBeneficio', tipoPrestacion: 'PBU/PC/PAP', moratoria: false,
    fechas: { fad: new Date('2015-03-16T00:00:00Z'), cese: '2015-02-28', solicitud: '16/03/2015', alta: '2015-06-01', acuerdo: new Date('2015-05-20T00:00:00Z'), fechaInicialPago: '2015-03-16' },
    impresos: { W: 1000, sumatoriaDep: 120000, periodoDep: { desde: '2005-03', hasta: '2015-02' }, R: null, sumatoriaAut: null, ingresoBase: null, PBU: 500, PC: 300, PAP: 200, totalMensual: 1000 },
    tiempos: { informado: { antes: { dep: T(10), aut: T(0), sim: T(0) }, despues: { dep: T(20, 6), aut: T(0), sim: T(0) }, total: T(30, 6) }, tomado: { antes: { dep: T(10), aut: T(0), sim: T(0) }, despues: { dep: T(20, 6), aut: T(0), sim: T(0) }, total: T(30, 6) } },
    prpa: Array.from({ length: 120 }, (_, i) => ({ periodo: `20${String(5 + Math.floor((i + 2) / 12)).padStart(2, '0')}-${String(((i + 2) % 12) + 1).padStart(2, '0')}`, importe: 1000, actualizado: 1000 })),
    categoriasAutonomo: [],
    calidad: { ok: true, advertencias: [], controles: { fechas: { ok: true, inconsistentes: 0 }, sumaDep: { ok: true, suma: 120000, impreso: 120000, diferencia: 0, filasSinValor: 0 }, W: { ok: true, impreso: 1000, calculado: 1000, divisor: 120 }, filas: { ok: true, leidas: 120, esperadas: 120, huecos: [], fueraDelPeriodo: 0 }, mensual: { ok: true, calculado: 1000, impreso: 1000, conceptos: 3 }, retroactivo: { ok: true, calculado: 5000, impreso: 5000, conceptos: 3 } } },
    hoja: { paginas: [1, 2, 3], conceptos: { mensual: [{}, {}, {}], retroactivo: [{}, {}, {}] } },
  };
}

test('isoDia: Date, ISO y DD/MM/AAAA', () => {
  assert.equal(isoDia(new Date('2015-03-16T00:00:00Z')), '2015-03-16');
  assert.equal(isoDia('2015-03-16T03:00:00.000Z'), '2015-03-16');
  assert.equal(isoDia('16/03/2015'), '2015-03-16');
  assert.equal(isoDia(null), null);
  assert.equal(isoDia('ilegible'), null);
});

test('clasePrestacion: rótulos degradados por el OCR', () => {
  assert.equal(clasePrestacion('PBU/PC/PAP'), 'general');
  assert.equal(clasePrestacion('PRU/PC/PAR'), 'general');
  assert.equal(clasePrestacion('PBU-PC-PAP'), 'general');
  assert.equal(clasePrestacion('PBU/PC/PAP - MORATORIA - REP'), 'moratoria');
  assert.equal(clasePrestacion('PBU/PC/PAP', true), 'moratoria');
  assert.equal(clasePrestacion('PENSION DIRECTA PBU/PC/PAP'), 'pension');
  assert.equal(clasePrestacion('Pensión derivada'), 'pension');
  assert.equal(clasePrestacion('RETIRO TRANS.INVALIDEZ'), 'invalidez');
  assert.equal(clasePrestacion('ANTICIPADA'), 'anticipada');
  assert.equal(clasePrestacion('EDAD AVANZADA'), 'edad_avanzada');
  assert.equal(clasePrestacion(''), 'sin_leer');
  assert.equal(clasePrestacion(null), 'sin_leer');
  assert.equal(clasePrestacion('EL'), 'otra');
});

test('diagnóstico de una constancia bien leída: nada falta ni es dudoso', () => {
  const dg = diagnosticoLectura(limpia(), { estado: 'cerrado', causas: [], componentes: {} }, null, HOY);
  assert.deepEqual(dg.faltan, []);
  assert.deepEqual(dg.dudosos, []);
  assert.equal(campo(dg, 'fad').valor, '2015-03-16');
  assert.equal(campo(dg, 'solicitud').valor, '2015-03-16');
  assert.equal(campo(dg, 'tiempos.total').valor, '30a 6m 0d');
  assert.equal(campo(dg, 'R').estado, 'no_aplica');
  assert.equal(campo(dg, 'ingresoBase').estado, 'no_aplica');
  assert.equal(dg.bloques.filas.estado, 'leido');
  assert.equal(dg.bloques.categorias.estado, 'no_aplica');
  assert.equal(dg.bloques.conceptos.mensual.estado, 'leido');
  assert.equal(dg.resumen.faltan, 0);
});

test('diagnóstico: FAD, tiempos e importes que no se leyeron quedan como «falta» con su motivo', () => {
  const d = limpia();
  d.fechas.fad = null; d.fechas.cese = null;
  d.tiempos = { informado: { antes: { dep: T(0), aut: T(0), sim: T(0) }, despues: { dep: T(0), aut: T(0), sim: T(0) }, total: T(0) }, tomado: { antes: { dep: T(0), aut: T(0), sim: T(0) }, despues: { dep: T(0), aut: T(0), sim: T(0) }, total: T(0) } };
  d.impresos.PBU = null; d.impresos.PC = 0; d.tipoPrestacion = '';
  const dg = diagnosticoLectura(d, { estado: 'insumo', causas: ['sin FAD leída'], componentes: {}, revision: { motivos: ['fad_no_leida', 'sin_tiempos'] } }, null, HOY);
  assert.deepEqual(dg.faltan.sort(), ['PBU', 'PC', 'cese', 'fad', 'tiempos', 'tipoPrestacion']);
  assert.equal(campo(dg, 'fad').requerido, true);
  assert.match(campo(dg, 'fad').motivo, /no puede correr/);
  assert.equal(campo(dg, 'PC').motivo, 'se leyó cero');
  assert.equal(campo(dg, 'tiempos.total').estado, 'falta');
  assert.equal(dg.resumen.faltan, 6);
});

test('diagnóstico: controles que no cierran y filas dudosas quedan como «dudoso»', () => {
  const d = limpia();
  d.prpa[3].dudosa = true; d.prpa[7].dudosa = true;
  d.calidad.controles.sumaDep = { ok: false, suma: 110000, impreso: 120000, diferencia: 10000, filasSinValor: 1 };
  d.calidad.controles.W = { ok: false, impreso: 1000, calculado: 916.67, divisor: 120 };
  d.calidad.controles.filas = { ok: false, leidas: 118, esperadas: 120, huecos: ['2010-01', '2010-02'], fueraDelPeriodo: 0 };
  d.calidad.controles.mensual.ok = false;
  d.calidad.advertencias = ['concepto_inferido:PAP'];
  d.tiempos.tomado.total = T(25);
  d.fechas.acuerdo = '2031-01-01';
  const ev = { estado: 'insumo', causas: ['fecha leída corregida'], revision: { motivos: ['filas_ocr'] }, correccionesFecha: [{ campo: 'fecha.cese', leido: '2051-02', corregido: '2015-02' }, { campo: 'fila.periodo', leido: '2099-01', corregido: null }], componentes: { PBU: { estado: 'insumo', nota: 'PBU impresa mal leída: 3 veces la del motor' }, W: { estado: 'insumo', nota: 'filas leídas incompletas o con errores de lectura (la suma de filas no da la sumatoria impresa)' }, PC: { estado: 'insumo', nota: 'tiempos leídos inconsistentes' }, sumatoria: { estado: 'insumo', nota: 'filas leídas incompletas' } } };
  const dg = diagnosticoLectura(d, ev, null, HOY);
  assert.deepEqual(dg.faltan, []);
  for (const k of ['W', 'PAP', 'totalMensual', 'tiempos', 'filas', 'cese', 'acuerdo']) assert.ok(dg.dudosos.includes(k), `${k} dudoso`);
  assert.match(campo(dg, 'W').motivo, /sumatoria ÷ 120/);
  assert.match(campo(dg, 'cese').motivo, /2051-02.*2015-02/);
  assert.match(campo(dg, 'acuerdo').motivo, /imposible o futura/);
  assert.match(campo(dg, 'tiempos.total').motivo, /no da el total/);
  assert.equal(campo(dg, 'PC').estado, 'leido');
  assert.equal(campo(dg, 'PBU').estado, 'dudoso');
  assert.match(campo(dg, 'PBU').motivo, /mal leída/);
  assert.equal(campo(dg, 'sumatoriaDep').estado, 'leido');
  assert.equal(campo(dg, 'PC').evaluador, 'tiempos leídos inconsistentes');
  assert.equal(campo(dg, 'sumatoriaDep').evaluador, 'filas leídas incompletas');
  assert.deepEqual(dg.bloques.filas.dudosas, [d.prpa[3].periodo, d.prpa[7].periodo]);
  assert.equal(dg.bloques.filas.huecos.length, 2);
  assert.ok(dg.bloques.filas.motivos.some((m) => /sumatoria impresa/.test(m)));
  assert.ok(dg.bloques.filas.motivos.some((m) => /2 filas dudosas/.test(m)));
});

test('diagnóstico: autónomos, art. 97 y pensión cambian qué campos aplican', () => {
  const d = limpia();
  d.tipoPrestacion = 'RETIRO TRANS.INVALIDEZ'; d.impresos.R = 400; d.impresos.sumatoriaAut = null;
  d.categoriasAutonomo = [{ desde: '1990-01', hasta: '1991-12', categoria: 'A', meses: 24, renta: 400 }, { desde: '1992-01', hasta: null, categoria: null, meses: 0, renta: 0, dudosa: true }];
  d.calidad.controles.sumaAut = { ok: false, suma: 9600, impreso: 20000, diferencia: 10400, filas: 2 };
  const dg = diagnosticoLectura(d, { estado: 'insumo', causas: [], componentes: {}, revision: { motivos: ['categorias_ocr'] } }, null, HOY);
  assert.equal(campo(dg, 'ingresoBase').estado, 'falta');
  assert.equal(campo(dg, 'ingresoBase').requerido, true);
  assert.equal(campo(dg, 'sumatoriaAut').estado, 'falta');
  assert.equal(campo(dg, 'R').estado, 'leido');
  assert.equal(dg.bloques.categorias.estado, 'dudoso');
  assert.equal(dg.bloques.categorias.sinPeriodo, 1);
  assert.equal(dg.bloques.categorias.sinCategoria, 1);
  assert.equal(campo(dg, 'fallecimiento'), undefined);
  const p = limpia(); p.tipoPrestacion = 'PENSION DERIVADA';
  assert.equal(campo(diagnosticoLectura(p, {}, null, HOY), 'fallecimiento').estado, 'falta');
});

test('diagnóstico con la proyección liviana del listado (sin filas): sale de los controles y advertencias', () => {
  const d = limpia(); delete d.prpa; delete d.categoriasAutonomo; delete d.hoja.conceptos;
  d.calidad.advertencias = ['filas_dudosas:4', 'meses_sin_fila:3'];
  d.calidad.controles.filas = { ok: false, leidas: 117, esperadas: 120, huecos: ['2010-01', '2010-02', '2010-03'] };
  const dg = diagnosticoLectura(d, { estado: 'insumo', revision: { motivos: ['filas_ocr'], detalle: { dudosas: 4 } } }, null, HOY);
  assert.equal(dg.bloques.filas.leidas, 117);
  assert.equal(dg.bloques.filas.nDudosas, 4);
  assert.equal(dg.bloques.filas.estado, 'dudoso');
  assert.equal(dg.bloques.conceptos.mensual.n, 3);
  assert.deepEqual(dg.dudosos, ['filas']);
});

test('diagnóstico: lo que corrigió el revisor pasa a «corregido» y conserva lo leído', () => {
  const d = limpia(); d.fechas.fad = null; d.impresos.W = null; d.calidad.controles.sumaDep.ok = false;
  const rv = { estado: 'corregida', correcciones: { fechas: { fad: '2015-03-16' }, impresos: { W: 1000 }, filas: [{ periodo: '2005-03', importe: 1 }], tiempos: { antes: { dep: T(11) }, despues: {}, total: T(11) }, moratoria: true, tipoPrestacion: 'PBU/PC/PAP - MORATORIA' } };
  const dg = diagnosticoLectura(d, { estado: 'insumo', revision: { motivos: ['fad_no_leida'] } }, rv, HOY);
  assert.equal(campo(dg, 'fad').estado, 'corregido');
  assert.equal(campo(dg, 'fad').leido, null);
  assert.equal(campo(dg, 'W').valor, 1000);
  assert.equal(campo(dg, 'moratoria').valor, true);
  assert.equal(campo(dg, 'tiempos.total').valor, '11a 0m 0d');
  assert.equal(campo(dg, 'tiempos.total').leido, '30a 6m 0d');
  assert.equal(dg.bloques.filas.estado, 'corregido');
  assert.ok(!dg.faltan.includes('fad'));
  assert.ok(dg.resumen.corregidos >= 4);
  // una revisión que no es «corregida» no cambia la lectura
  assert.equal(campo(diagnosticoLectura(d, {}, { estado: 'validada', correcciones: rv.correcciones }, HOY), 'fad').estado, 'falta');
});

// ── listado ─────────────────────────────────────────────────────────────────────────────────────────────────────
function items() {
  const base = (n, extra) => {
    const d = limpia(); Object.assign(d, { causaId: `${n}`.repeat(24), causaNumber: 1000 + n, causaYear: 2018 + n, juzgado: n, secretaria: 1, url: `https://ejemplo.invalid/${n}.pdf`, docKey: `url:${n}`, hojaIdx: 0, movFecha: `2020-0${n}-10` }, extra.prpa || {});
    const ev = { _id: `${n}`.repeat(24), estado: 'insumo', fadMes: '2015-03', causas: [], componentes: {}, revision: { motivos: [], estado: null }, ...(extra.ev || {}) };
    const it = itemBeneficio(ev, d, extra.ctx || { beneficio: { copias: 1 }, enRegistro: true });
    it.caratula = extra.caratula || ''; it.caratulaNorm = (extra.caratula || '').toLowerCase();
    return it;
  };
  const sinFad = limpia(); sinFad.fechas = { ...sinFad.fechas, fad: null };
  return [
    base(1, { caratula: 'alfa c/ anses s/reajustes varios', ev: { revision: { motivos: ['filas_ocr'], estado: 'pendiente' } }, ctx: { beneficio: { copias: 3 }, enRegistro: true } }),
    base(2, { caratula: 'beta c/ anses s/reajustes varios', prpa: { fechas: sinFad.fechas, tipoPrestacion: 'PENSION DIRECTA' }, ev: { fadMes: null, revision: { motivos: ['fad_no_leida', 'sin_tiempos'], estado: 'pendiente' } } }),
    base(3, { caratula: 'gama c/ anses s/reajustes varios', ev: { revision: { motivos: ['filas_ocr'], estado: 'corregida' } }, ctx: { enRegistro: true } }), // copia no canónica
    base(4, { caratula: 'delta c/ anses s/reajustes varios', prpa: { moratoria: true }, ctx: { enRegistro: false, cargas: { n: 1, estado: 'pendiente' } } }), // causa nueva para el registro
  ];
}

test('itemBeneficio: identificadores de la causa y de la constancia, clase, pendientes y canónica', () => {
  const [a, b, c, d] = items();
  assert.equal(a.causaNumber, 1001); assert.equal(a.causaYear, 2019); assert.deepEqual(a.paginas, [1, 2, 3]); assert.equal(a.movFecha, '2020-01-10');
  assert.equal(a.copias, 3); assert.equal(a.canonica, true); assert.equal(a.clase, 'general');
  assert.equal(b.clase, 'pension'); assert.equal(b.fadMes, null); assert.ok(b.faltan.includes('fad'));
  assert.equal(c.canonica, false);
  assert.equal(d.canonica, true); assert.equal(d.clase, 'moratoria'); assert.equal(d.cargas, 1); assert.equal(d.cargaEstado, 'pendiente');
});

test('filtrarBeneficios: alcance, filtros, texto y orden', () => {
  const xs = items();
  const ids = (q) => filtrarBeneficios(xs, q).docs.map((x) => x.causaNumber);
  assert.deepEqual(ids({}), [1004, 1002, 1001]); // beneficios, expediente descendente
  assert.deepEqual(ids({ alcance: 'constancias', orden: 'expediente' }), [1001, 1002, 1003, 1004]);
  assert.deepEqual(ids({ motivo: 'filas_ocr' }), [1001]);
  assert.deepEqual(ids({ motivo: 'filas_ocr', alcance: 'constancias' }), [1003, 1001]);
  assert.deepEqual(ids({ motivo: 'ninguno' }), [1004]);
  assert.deepEqual(ids({ motivo: 'no_existe' }), [1004, 1002, 1001]);
  assert.deepEqual(ids({ clase: 'pension' }), [1002]);
  assert.deepEqual(ids({ clase: 'moratoria' }), [1004]);
  assert.deepEqual(ids({ anio: '2019' }), [1001]);
  assert.deepEqual(ids({ fadAnio: 'sin' }), [1002]);
  assert.deepEqual(ids({ fadAnio: '2015' }), [1004, 1001]);
  assert.deepEqual(ids({ falta: 'fad' }), [1002]);
  assert.deepEqual(ids({ revision: 'corregida', alcance: 'constancias' }), [1003]);
  assert.deepEqual(ids({ carga: 'con' }), [1004]);
  assert.deepEqual(ids({ q: '1002/2020' }), [1002]);
  assert.deepEqual(ids({ q: '1002/20' }), [1002]);
  assert.deepEqual(ids({ q: '100' }), [1004, 1002, 1001]);
  assert.deepEqual(ids({ q: 'BÉTA' }), [1002]);
  assert.deepEqual(ids({ q: '2'.repeat(24) }), [1002]);
  assert.deepEqual(ids({ q: 'pension' }), [1002]);
  assert.deepEqual(ids({ orden: 'pendientes' }).slice(-1), [1002]); // el que más datos tiene por completar, al final
  assert.deepEqual(ids({ orden: 'caratula' }), [1001, 1002, 1004]);
  assert.deepEqual(ids({ orden: '-fad' }).slice(-1), [1002]);
});

test('facetasBeneficios: conteos del alcance', () => {
  const { base } = filtrarBeneficios(items(), { motivo: 'filas_ocr' });
  const f = facetasBeneficios(base);
  assert.deepEqual(f.motivo, { filas_ocr: 1, fad_no_leida: 1, sin_tiempos: 1, ninguno: 1 });
  assert.deepEqual(f.clase, { general: 1, pension: 1, moratoria: 1 });
  assert.deepEqual(f.anio, { 2019: 1, 2020: 1, 2022: 1 });
  assert.equal(f.fadAnio.sin, 1);
  assert.equal(f.falta.fad, 1);
  assert.equal(f.revision.sin_revisar, 3);
});
