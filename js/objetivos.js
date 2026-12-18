// Pestaña «Objetivos»: los objetivos a 6 meses (tabla objetivos, cualquier área menos «semana») por áreas,
// para ir tachando, con el progreso de cada área y el total. Ningún dato personal aquí.
import { leer, guardar, actualizar, borrar } from './datos.js';
import { hoyISO, deISO, MESES } from './fechas.js';
import { esc, nuevoId, num, abrirFormulario, cabeceraGrande, ICONO_EDITAR, CHECK } from './ui.js';
import { entrada, ajustarTitulo } from './movimiento.js';

// Áreas que salen siempre (aunque estén vacías), en este orden; si hay otras en la tabla, van detrás
const AREAS = [['fisico', 'Physical'], ['negocio', 'Business'], ['estudios', 'Studies'], ['habitos', 'Habits']];
const TIPOS = [['casilla', 'Done or not'], ['contador', 'Number that goes up (with − and +)'], ['peso', 'Weight (kilos to reach)']];
let raiz = null, objetivos = [], pesos = [];

export async function montar(el) {
  raiz = el;
  raiz.addEventListener('click', alHacerClic);
  addEventListener('resize', () => { if (!raiz.hidden) ajustarTitulo(raiz); });
  await refrescar();
  entrada(raiz);
}

export async function refrescar() {
  if (!raiz) return;
  const [objs, ps] = await Promise.all([leer('objetivos', { orden: 'orden' }), leer('pesos', { orden: 'fecha' })]);
  objetivos = objs.filter(o => o.area !== 'semana');
  pesos = ps;
  pintar();
}

// ---------- Cálculos ----------
const nombreArea = a => AREAS.find(x => x[0] === a)?.[1] ?? a.charAt(0).toUpperCase() + a.slice(1);
const areas = () => [...AREAS.map(a => a[0]), ...[...new Set(objetivos.map(o => o.area))].filter(a => !AREAS.some(x => x[0] === a))];

// Cuánto lleva hecho cada objetivo, de 0 a 1
function avance(o) {
  if (o.hecho_el) return 1;
  if (o.tipo === 'contador') return o.meta ? Math.min(1, Number(o.cuenta) / Number(o.meta)) : 0;
  if (o.tipo === 'peso' && o.meta != null && pesos.length > 1) {
    const ini = Number(pesos[0].kg), act = Number(pesos[pesos.length - 1].kg), meta = Number(o.meta);
    if (ini === meta) return 1;
    return Math.max(0, Math.min(1, (ini - act) / (ini - meta)));
  }
  return 0;
}
const media = lista => lista.length ? lista.reduce((s, o) => s + avance(o), 0) / lista.length : 0;
function hasta() {
  const f = objetivos.map(o => o.fecha_limite).filter(Boolean).sort().pop();
  if (!f) return '';
  const d = deISO(f);
  return `until ${MESES[d.getMonth()]} ${d.getFullYear()}`;
}

// ---------- Pintar ----------
function pintar() {
  raiz.classList.remove('entrando');
  const hechos = objetivos.filter(o => avance(o) >= 1).length;
  const estado = objetivos.length ? `${hechos} of ${objetivos.length} done${hasta() ? ' · ' + hasta() : ''}` : 'no goals yet';
  raiz.innerHTML = `<div class="pagina">
    ${cabeceraGrande('Goals', esc(estado), '<button type="button" class="boton peq principal-b" data-acc="nuevo">Add goal</button>')}
    ${tarjetaResumen()}
    <div class="rejilla-areas">${areas().map(tarjetaArea).join('')}</div>
  </div>`;
  ajustarTitulo(raiz);
}

function tarjetaResumen() {
  const total = Math.round(100 * media(objetivos));
  return `<section class="tarjeta ap resumen-obj">
    <div><p class="cifra-semana"><span data-contar="${total}">${total}</span><span class="tenue">%</span></p><p class="etiqueta">of the total, counting your progress on each one</p></div>
    <ul class="areas-barras">${areas().map(a => {
      const l = objetivos.filter(o => o.area === a), p = media(l);
      return `<li><span>${esc(nombreArea(a))}</span><div class="barra" aria-hidden="true"><i style="--p:${p.toFixed(3)}"></i></div><span class="etiqueta">${l.length ? Math.round(100 * p) + ' %' : '—'}</span></li>`;
    }).join('')}</ul>
  </section>`;
}

function textoCifra(o) {
  if (o.tipo === 'peso') {
    const act = pesos[pesos.length - 1];
    return `${act ? num(act.kg, 1) + ' kg' : 'no weights'} → ${o.meta != null ? num(o.meta, 1) + ' kg' : '?'}`;
  }
  return `${num(o.cuenta, 1)}${o.meta ? ' of ' + num(o.meta, 1) : ''}${o.unidad ? ' ' + o.unidad : ''}`;
}

function filaObjetivo(o) {
  const p = avance(o), h = p >= 1;
  const control = o.tipo === 'contador'
    ? `<span class="obj-cont"><button type="button" class="mini" data-acc="contar" data-id="${esc(o.id)}" data-d="-1" aria-label="Remove">−</button><button type="button" class="mini" data-acc="contar" data-id="${esc(o.id)}" data-d="1" aria-label="Add">+</button></span>`
    : `<button type="button" class="bl-check" data-acc="tachar" data-id="${esc(o.id)}" aria-pressed="${h}" aria-label="${h ? 'Unmark' : 'Mark as done'}: ${esc(o.texto)}"><span class="bl-c">${CHECK}</span></button>`;
  const limite = o.fecha_limite ? (() => { const d = deISO(o.fecha_limite); return `by ${d.getDate()} ${MESES[d.getMonth()]}`; })() : '';
  return `<li class="obj${h ? ' hecho' : ''}">
    ${control}
    <span class="obj-cuerpo"><span class="obj-t">${esc(o.texto)}</span>
      <span class="etiqueta">${o.tipo !== 'casilla' ? esc(textoCifra(o)) : ''}${o.tipo !== 'casilla' && limite ? ' · ' : ''}${limite}${h && o.hecho_el ? ` · done` : ''}</span>
      ${o.tipo !== 'casilla' && !h ? `<span class="barra" aria-hidden="true"><i style="--p:${p.toFixed(3)}"></i></span>` : ''}
    </span>
    <button type="button" class="editar" data-acc="editar" data-id="${esc(o.id)}" aria-label="Edit ${esc(o.texto)}">${ICONO_EDITAR}</button>
  </li>`;
}

function tarjetaArea(a) {
  const l = objetivos.filter(o => o.area === a).sort((x, y) => (x.orden ?? 0) - (y.orden ?? 0));
  const h = l.filter(o => avance(o) >= 1).length;
  return `<section class="tarjeta ap">
    <div class="tarjeta-cab"><h2>${esc(nombreArea(a))}</h2>${l.length ? `<span class="etiqueta">${h} of ${l.length}</span>` : ''}</div>
    ${l.length ? `<ol class="objs">${l.map(filaObjetivo).join('')}</ol>` : '<p class="vacio">No goals in this area yet.</p>'}
    <div class="acciones"><button type="button" class="enlace" data-acc="nuevo" data-area="${esc(a)}">Add to ${esc(nombreArea(a).toLowerCase())}</button></div>
  </section>`;
}

// ---------- Acciones ----------
function alHacerClic(e) {
  const el = e.target.closest('button[data-acc]');
  if (!el) return;
  const { acc, id } = el.dataset, o = objetivos.find(x => x.id === id);
  if (acc === 'tachar') {
    o.hecho_el = o.hecho_el ? null : hoyISO();
    actualizar('objetivos', { id: o.id, hecho_el: o.hecho_el });
    pintar();
  } else if (acc === 'contar') {
    o.cuenta = Math.max(0, Number(o.cuenta || 0) + Number(el.dataset.d) * Number(o.paso || 1));
    o.hecho_el = o.meta && o.cuenta >= Number(o.meta) ? (o.hecho_el || hoyISO()) : null;
    actualizar('objetivos', { id: o.id, cuenta: o.cuenta, hecho_el: o.hecho_el });
    pintar();
  } else if (acc === 'nuevo') formulario(null, el.dataset.area);
  else if (acc === 'editar') formulario(o);
}

function formulario(o, area = 'fisico') {
  abrirFormulario({
    titulo: o ? 'Edit goal' : 'New goal',
    campos: [
      { nombre: 'texto', etiqueta: 'What', valor: o?.texto || '', obligatorio: true },
      { nombre: 'area', etiqueta: 'Area', tipo: 'select', valor: o?.area || area, opciones: areas().map(a => [a, nombreArea(a)]) },
      { nombre: 'tipo', etiqueta: 'How it counts', tipo: 'select', valor: o?.tipo || 'casilla', opciones: TIPOS },
      { nombre: 'meta', etiqueta: 'Target (number or kilos; not needed for "done or not")', tipo: 'number', valor: o?.meta ?? '' },
      { nombre: 'paso', etiqueta: 'How much each + adds (usually 1)', tipo: 'number', valor: o?.paso ?? 1 },
      { nombre: 'unidad', etiqueta: 'Unit (optional: clients, hours…)', valor: o?.unidad || '' },
      { nombre: 'fecha_limite', etiqueta: 'Deadline (optional)', tipo: 'date', valor: o?.fecha_limite || '' },
    ],
    alGuardar: v => {
      const fila = { id: o?.id || nuevoId('obj'), area: v.area, tipo: v.tipo, texto: v.texto, meta: v.meta, paso: v.paso ?? 1, unidad: v.unidad || '',
        fecha_limite: v.fecha_limite || null, cuenta: o?.cuenta ?? 0, hecho_el: o?.hecho_el ?? null, orden: o?.orden ?? objetivos.length + 1 };
      objetivos = o ? objetivos.map(x => x.id === o.id ? fila : x) : [...objetivos, fila];
      guardar('objetivos', fila);
      pintar();
    },
    alBorrar: o ? () => { objetivos = objetivos.filter(x => x.id !== o.id); borrar('objetivos', { id: o.id }); pintar(); } : null,
  });
}
