const test = require('node:test');
const assert = require('node:assert/strict');
const { LISTAS, MESES_CON_82, filtroLista } = require('../src/utils/hcConceptos');

test('filtroLista: cada listado filtra constancias y arma su condición sobre conceptos', () => {
  for (const l of LISTAS) {
    const f = filtroLista(l.id);
    assert.equal(f.fuente, 'detalleBeneficio');
    assert.ok(Object.keys(f).some((k) => k.startsWith('conceptos.')), l.id);
    assert.ok(l.titulo && l.descripcion && ['apartamiento', 'sinExplicar', 'diferencia'].includes(l.grupo));
  }
  assert.equal(new Set(LISTAS.map((l) => l.id)).size, LISTAS.length);
});

test('filtroLista: soloBase limita a los casos con PBU, PC y PAP cerradas; un id desconocido da null', () => {
  assert.equal(filtroLista('minimo3786').estado, undefined);
  assert.deepEqual(filtroLista('minimo3786', { soloBase: true }).estado, { $in: ['cerrado', 'explicado', 'abierto', 'cerrado_salvo_filas'] });
  assert.equal(filtroLista('noExiste'), null);
});

test('minimoSin82: sin moratoria, al mínimo legal y en meses en que regía el suplemento', () => {
  const f = filtroLista('minimoSin82');
  assert.deepEqual(f.moratoria, { $ne: true });
  assert.ok(f['conceptos.haberAlMinimo.origen'].$not.test('acuerdo+82'));
  assert.ok(!f['conceptos.haberAlMinimo.origen'].$not.test('acuerdo'));
  assert.ok(MESES_CON_82.includes('2018-01') && !MESES_CON_82.includes('2018-06') && !MESES_CON_82.includes('2017-12'));
});
