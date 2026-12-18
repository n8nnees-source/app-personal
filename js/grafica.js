// Gráficas de línea en SVG, dibujadas al ancho real de su tarjeta (así la letra no se encoge en el móvil).
// Un solo eje Y. Puntos sueltos en gris (cada dato) y una línea cereza (lo principal: la media, la marca…).
// Cada punto lleva <title>: al pasar el ratón o mantener el dedo se ve su valor.
import { deISO, MESES_CORTOS } from './fechas.js';
import { esc } from './ui.js';

const opciones = new Map();
let contador = 0;

// Deja un hueco en el HTML; dibujar(raiz) lo rellena cuando ya se sabe su ancho
export function hueco(prefijo, o) {
  const id = `${prefijo}${++contador}`;
  opciones.set(id, o);
  return `<div class="graf-hueco" data-g="${id}" style="height:${o.alto || 180}px"></div>`;
}
export function limpiar(prefijo) { for (const k of [...opciones.keys()]) if (k.startsWith(prefijo)) opciones.delete(k); }
export function dibujar(raiz) {
  for (const el of raiz.querySelectorAll('.graf-hueco')) {
    const o = opciones.get(el.dataset.g);
    if (o && el.clientWidth) el.innerHTML = svg(o, el.clientWidth);
  }
}

const fechaCorta = iso => { const d = deISO(iso); return `${d.getDate()} ${MESES_CORTOS[d.getMonth()]}`; };

// o: { puntos: [{x: 'AAAA-MM-DD', y}], linea: [{x, y, texto?}], formato: v => '72,4 kg', alto, etiqueta, meta?: línea a trazos }
function svg(o, W) {
  const { puntos = [], linea = [], formato = String, alto: H = 180, etiqueta = '', meta = null } = o;
  const todos = [...puntos, ...linea];
  if (!todos.length) return '';
  const izq = 46, der = 10, arr = 10, abj = 26;
  const ts = todos.map(p => deISO(p.x).getTime()), ys = [...todos.map(p => p.y), ...(meta == null ? [] : [meta])];
  let x0 = Math.min(...ts), x1 = Math.max(...ts);
  if (x0 === x1) { x0 -= 3 * 864e5; x1 += 3 * 864e5; }
  let y0 = Math.min(...ys), y1 = Math.max(...ys);
  const m = (y1 - y0) * 0.15 || Math.max(1, Math.abs(y1) * 0.02);
  y0 -= m; y1 += m;
  const X = iso => izq + (deISO(iso).getTime() - x0) / (x1 - x0) * (W - izq - der);
  const Y = v => arr + (y1 - v) / (y1 - y0) * (H - arr - abj);
  const r = n => n.toFixed(1);
  // Rejilla discreta: 3 líneas con su valor a la izquierda
  const rejilla = [0, 0.5, 1].map(t => {
    const v = y0 + m + t * (y1 - y0 - 2 * m), yy = r(Y(v));
    return `<line class="rejilla" x1="${izq}" x2="${W - der}" y1="${yy}" y2="${yy}"/><text class="eje" x="${izq - 8}" y="${yy}" text-anchor="end" dominant-baseline="middle">${esc(formato(v))}</text>`;
  }).join('');
  const ejeX = `<text class="eje" x="${izq}" y="${H - 6}">${fechaCorta(todos.reduce((a, p) => p.x < a ? p.x : a, todos[0].x))}</text>
    <text class="eje" x="${W - der}" y="${H - 6}" text-anchor="end">${fechaCorta(todos.reduce((a, p) => p.x > a ? p.x : a, todos[0].x))}</text>`;
  const sueltos = puntos.map(p => `<circle class="graf-dato" cx="${r(X(p.x))}" cy="${r(Y(p.y))}" r="3.5"><title>${esc(fechaCorta(p.x))}: ${esc(formato(p.y))}</title></circle>`).join('');
  const ln = [...linea].sort((a, b) => a.x < b.x ? -1 : 1);
  const camino = ln.map((p, i) => `${i ? 'L' : 'M'}${r(X(p.x))} ${r(Y(p.y))}`).join(' ');
  // Un punto en cada dato de la línea si hay pocos (si hay muchos, solo la línea)
  const marcas = ln.length <= 30 ? ln.map(p => `<circle class="graf-marca" cx="${r(X(p.x))}" cy="${r(Y(p.y))}" r="4"/>`).join('') : '';
  const zonas = ln.map(p => `<circle class="zona" cx="${r(X(p.x))}" cy="${r(Y(p.y))}" r="14"><title>${esc(p.texto || fechaCorta(p.x))}: ${esc(formato(p.y))}</title></circle>`).join('');
  const ult = ln[ln.length - 1];
  return `<svg class="grafica-viva" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(etiqueta)}">
    ${rejilla}${ejeX}${meta == null ? '' : `<line class="graf-meta" x1="${izq}" x2="${W - der}" y1="${r(Y(meta))}" y2="${r(Y(meta))}"/>`}${sueltos}
    ${ln.length > 1 ? `<path class="graf-linea" pathLength="1" d="${camino}"/>` : ''}
    ${puntos.length ? '' : marcas}
    ${ult ? `<circle class="graf-punto" cx="${r(X(ult.x))}" cy="${r(Y(ult.y))}" r="4"/>` : ''}
    ${zonas}
  </svg>`;
}
