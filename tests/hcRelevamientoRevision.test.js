'use strict';
/**
 * Listado de beneficios en revisión y correcciones manuales del relevamiento del haber de caja. Sin base: el índice y
 * las carátulas se inyectan por los puntos de acceso del controller. Datos sintéticos.
 */
const test = require('node:test');
const assert = require('node:assert/strict');

const controller = require('../src/controllers/hcRelevamientoController');
const { itemBeneficio } = require('../src/utils/hcLectura');

const T = (a, m = 0, d = 0) => ({ a, m, d });
function item(n, { motivos = [], canonica = true, tipo = 'PBU/PC/PAP', fad = '2015-03-16' } = {}) {
  const prpa = {
    causaId: `${n}`.repeat(24), causaNumber: 500 + n, causaYear: 2020, tipoPrestacion: tipo, url: `https://ejemplo.invalid/${n}.pdf`, docKey: `url:${n}`,
    fechas: { fad, alta: '2015-06-01' }, impresos: { W: 1000, sumatoriaDep: 120000, PBU: 1, PC: 1, PAP: 1, periodoDep: { desde: '2005-03', hasta: '2015-02' } },
    tiempos: { tomado: { antes: { dep: T(10) }, despues: { dep: T(20) }, total: T(30) } }, calidad: { controles: { filas: { leidas: 120 } } }, hoja: { paginas: [1, 2] },
  };
  const ev = { _id: `${n}`.repeat(24), estado: 'insumo', fadMes: fad ? fad.slice(0, 7) : null, causas: [], revision: { motivos } };
  return itemBeneficio(ev, prpa, canonica ? { beneficio: { copias: 2 }, enRegistro: true } : { enRegistro: true });
}

function respuesta() {
  const r = { codigo: 200, cuerpo: null };
  r.status = (c) => { r.codigo = c; return r; };
  r.json = (x) => { r.cuerpo = x; return r; };
  return r;
}

function preparar() {
  controller._reiniciarIndice();
  const llamadas = { indice: 0, caratulas: [] };
  controller._cargarIndice = async () => { llamadas.indice++; return { items: [item(1, { motivos: ['filas_ocr'] }), item(2, { motivos: ['fad_no_leida'], fad: null, tipo: 'PENSION DIRECTA' }), item(3, { canonica: false })], creadoEn: Date.now() }; };
  controller._buscarCaratulas = async (ids) => { llamadas.caratulas.push(ids.length); return ids.map((id) => ({ _id: id, caratula: `PARTE ${id[0]} c/ ANSES` })); };
  return llamadas;
}

test('listBeneficiosRevision: página con carátulas, universo, facetas y sin campos internos', async () => {
  const llamadas = preparar();
  const res = respuesta();
  await controller.listBeneficiosRevision({ query: { limit: '1' } }, res);
  const d = res.cuerpo.data;
  assert.equal(res.cuerpo.success, true);
  assert.equal(d.total, 2); assert.equal(d.pages, 2); assert.equal(d.docs.length, 1);
  assert.deepEqual(d.universo, { beneficios: 2, constancias: 3 });
  assert.equal(d.docs[0].causaNumber, 502);
  assert.equal(d.docs[0].caratula, 'PARTE 2 c/ ANSES');
  assert.equal('caratulaNorm' in d.docs[0], false);
  assert.equal(d.facetas.motivo.filas_ocr, 1);
  assert.equal(d.etiquetas.clases.pension, 'Pensión');
  assert.ok(d.docs[0].faltan.includes('fad'));
  // segunda consulta: usa el índice en memoria
  await controller.listBeneficiosRevision({ query: { alcance: 'constancias' } }, respuesta());
  assert.equal(llamadas.indice, 1);
});

test('listBeneficiosRevision: buscar por carátula completa todas las carátulas antes de filtrar', async () => {
  preparar();
  const res = respuesta();
  await controller.listBeneficiosRevision({ query: { q: 'parte 1' } }, res);
  assert.equal(res.cuerpo.data.total, 1);
  assert.equal(res.cuerpo.data.docs[0].causaNumber, 501);
  const porNumero = respuesta();
  await controller.listBeneficiosRevision({ query: { q: '502/2020', motivo: 'fad_no_leida', clase: 'pension' } }, porNumero);
  assert.equal(porNumero.cuerpo.data.total, 1);
});

test('listBeneficiosRevision: refrescar=1 rearma el índice; un error de la base responde 500', async () => {
  const llamadas = preparar();
  await controller.listBeneficiosRevision({ query: {} }, respuesta());
  await controller.listBeneficiosRevision({ query: { refrescar: '1' } }, respuesta());
  assert.equal(llamadas.indice, 2);
  controller._reiniciarIndice();
  controller._cargarIndice = async () => { throw new Error('sin base'); };
  const res = respuesta();
  await controller.listBeneficiosRevision({ query: {} }, res);
  assert.equal(res.codigo, 500); assert.equal(res.cuerpo.success, false);
});

test('correcciones: categorías de autónomos, sumatoria de autónomos, ingreso base, fallecimiento y tipo de prestación', () => {
  const n = controller._normalizarCorrecciones;
  const c = n({
    fechas: { fad: '2015-03-16', fallecimiento: '2014-01-02' },
    impresos: { sumatoriaAut: '1500.5', ingresoBase: 900, W: '' },
    categorias: [{ desde: '1990-01', hasta: '1991-12', categoria: 'a' }, { desde: '1992-01', meses: '12', renta: '404.76' }],
    tipoPrestacion: ' pbu/pc/pap - moratoria ',
  });
  assert.deepEqual(c.fechas, { fad: '2015-03-16', fallecimiento: '2014-01-02' });
  assert.deepEqual(c.impresos, { sumatoriaAut: 1500.5, ingresoBase: 900 });
  assert.deepEqual(c.categorias, [{ desde: '1990-01', hasta: '1991-12', meses: undefined, categoria: 'A', renta: undefined }, { desde: '1992-01', hasta: undefined, meses: 12, categoria: undefined, renta: 404.76 }]);
  assert.equal(c.tipoPrestacion, 'PBU/PC/PAP - MORATORIA');
  assert.throws(() => n({ categorias: [{ desde: '1990', hasta: '1991-12', categoria: 'A' }] }), /desde inválido/);
  assert.throws(() => n({ categorias: [{ desde: '1990-01', categoria: 'A' }] }), /falta el hasta/);
  assert.throws(() => n({ categorias: [{ desde: '1990-01', hasta: '1989-12', categoria: 'A' }] }), /anterior al desde/);
  assert.throws(() => n({ categorias: [{ desde: '1990-01', hasta: '1990-12' }] }), /falta la categoría o la renta/);
  assert.throws(() => n({ categorias: [{ desde: '1990-01', hasta: '1990-12', categoria: '12' }] }), /categoría inválida/);
  assert.throws(() => n({ fechas: { fallecimiento: '02/01/2014' } }), /fecha fallecimiento inválida/);
  // lo que ya se aceptaba sigue igual
  assert.deepEqual(n({ impresos: { W: 10 }, moratoria: false }), { impresos: { W: 10 }, moratoria: false });
});
