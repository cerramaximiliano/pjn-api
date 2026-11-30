/**
 * Listados de conceptos del haber de caja para evaluar más adelante: apartamientos de ANSES anotados y diferencias sin
 * explicar de zona austral, complemento al mínimo y descuento por máximo (medición `conceptos` del evaluador,
 * pjn-liquidacion-worker/lib/hc-conceptos.js). Cada listado es un filtro sobre `previsional-hc-evaluaciones`.
 */

// Meses en que el 82 % del SMVM superó al haber mínimo (Ley 24.241 art. 125 bis): el suplemento regía.
const MESES_CON_82 = [
  '2018-01', '2018-02', '2018-03', '2018-04', '2018-05', '2018-07', '2018-08', '2018-09', '2018-10', '2018-11',
  '2019-08', '2019-10', '2019-11', '2021-10', '2021-11', '2022-08', '2022-10', '2022-11', '2022-12',
  '2023-01', '2023-02', '2023-04', '2023-05', '2023-06', '2023-07', '2023-08', '2023-09', '2023-10', '2023-11', '2023-12',
  '2024-01', '2024-02', '2024-03', '2024-04', '2024-05'
];

const LISTAS = [
  {
    id: 'minimo3786',
    grupo: 'apartamiento',
    titulo: 'Mínimo menos $ 37,86',
    descripcion: 'El mensual impreso suma el haber mínimo menos $ 37,86 (6/2006 a 2018). El retroactivo de la misma hoja está al mínimo entero y la obra social se calcula sobre el mínimo entero. Sin norma identificada; BlueCorp no lo tiene.',
    filtro: { 'conceptos.haberAlMinimo.estado': 'menos3786' }
  },
  {
    id: 'sinTope201511',
    grupo: 'apartamiento',
    titulo: 'Sin tope en 11/2015',
    descripcion: 'Constancias con acuerdo en 11/2015 y haber sobre el máximo ($ 31.495,73) que no descuentan el excedente: el total impreso más la obra social da el haber entero. En 10/2015, 12/2015 y 1–2/2016 sí se descuenta.',
    filtro: { 'conceptos.descuentoMaximo.estado': 'sinTope201511' }
  },
  {
    id: 'moratoriaSinComplemento',
    grupo: 'sinExplicar',
    titulo: 'Sin complemento, 2006–2007',
    descripcion: 'Hojas de 5/2006 a 12/2007, casi todas de moratoria, que pagan bajo el haber mínimo y no imprimen el renglón 088 del complemento. Sin explicar: buscar si el titular cobraba otro beneficio.',
    filtro: { 'conceptos.haberAlMinimo.estado': 'distinto', 'conceptos.complementoMinimo.estado': 'soloMotor', 'conceptos.haberAlMinimo.mes': { $gte: '2006-05', $lte: '2007-12' } }
  },
  {
    id: 'minimoSin82',
    grupo: 'sinExplicar',
    titulo: 'Al mínimo legal sin el 82 %',
    descripcion: 'Constancias sin moratoria al haber mínimo legal en meses en que regía el suplemento del 82 % del SMVM (art. 125 bis). La hoja de acuerdo no lo liquida; falta un recibo que lo muestre pagado. Mirar las de 30 años o más.',
    filtro: { moratoria: { $ne: true }, 'conceptos.haberAlMinimo.estado': { $in: ['ok', 'menos3786'] }, 'conceptos.haberAlMinimo.origen': { $not: /\+82$/ }, 'conceptos.haberAlMinimo.mes': { $in: MESES_CON_82 } }
  },
  {
    id: 'minimoDistinto',
    grupo: 'diferencia',
    titulo: 'Haber al mínimo distinto',
    descripcion: 'El bruto impreso no da el mínimo del motor ni por los renglones ni por el total. Lecturas rotas, mínimos publicados después del acuerdo y las hojas sin complemento de 2006–2007.',
    filtro: { 'conceptos.haberAlMinimo.estado': 'distinto' }
  },
  {
    id: 'maximoDistinto',
    grupo: 'diferencia',
    titulo: 'Descuento por máximo distinto',
    descripcion: 'Descuento de la Ley 24.463 impreso distinto del que da el motor, o presente de un solo lado (mensual sin leer, renglón mal asignado).',
    filtro: { 'conceptos.descuentoMaximo.estado': { $in: ['distinto', 'soloMotor', 'soloImpreso'] } }
  },
  {
    id: 'zonaDistinta',
    grupo: 'diferencia',
    titulo: 'Zona austral distinta',
    descripcion: 'Bonificación por zona austral impresa distinta de la del motor (20 % hasta 9/2008 y 40 % desde 10/2008, sobre el haber con suplemento y con la suma fija de 2020).',
    filtro: { 'conceptos.zonaAustral.estado': 'distinto' }
  }
];

// PBU, PC y PAP cerradas: la diferencia es del concepto y no de la base
const ESTADOS_BASE_CERRADA = ['cerrado', 'explicado', 'abierto', 'cerrado_salvo_filas'];

/** Filtro de Mongo de un listado; `soloBase` lo limita a los casos con la base cerrada. null si el listado no existe. */
function filtroLista(id, { soloBase = false } = {}) {
  const l = LISTAS.find((x) => x.id === id);
  if (!l) return null;
  return { fuente: 'detalleBeneficio', ...l.filtro, ...(soloBase ? { estado: { $in: ESTADOS_BASE_CERRADA } } : {}) };
}

module.exports = { LISTAS, MESES_CON_82, ESTADOS_BASE_CERRADA, filtroLista };
