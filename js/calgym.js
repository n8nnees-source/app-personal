// Calendario de gimnasio (vista de año, como el de Hevy). Sale en Progreso y en Plan › Entreno.
// Quien lo use deja un hueco <section data-calgym></section> y llama a pintarCalGym(hueco) después de pintar.
// Los datos (tabla entrenos) se cargan una vez y se comparten; al empezar, terminar o descartar un entreno se recargan solos.
// Día relleno en cereza = entreno terminado (tiene fin); solo con borde = empezado o en pausa (sin fin). Las cifras cuentan solo los terminados.
import { leer } from './datos.js';
import { hoyISO, deISO, sumarDias, diaSemana, lunesDe, MESES, MESES_CORTOS, DIAS } from './fechas.js';
import { esc, num, flechaSVG, FLECHA_IZQ, FLECHA_DER } from './ui.js';

let entrenos = null, rutinas = [], cargando = null;
let anio = Number(hoyISO().slice(0, 4));

export async function recargarCalGym() {
  cargando = Promise.all([leer('entrenos', { orden: 'fecha', cache: 'calgym' }), leer('rutinas', { orden: 'orden' })])
    .then(([ens, rts]) => { entrenos = ens; rutinas = rts; });
  await cargando;
  repintar();
}
window.addEventListener('entreno-terminado', () => recargarCalGym());
window.addEventListener('entreno-empezado', () => recargarCalGym());

const repintar = () => document.querySelectorAll('[data-calgym]').forEach(pintarCalGym);

export function pintarCalGym(el) {
  if (!el) return;
  el.onclick = alHacerClic;   // propiedad (no addEventListener): al repintar no se acumulan
  if (!entrenos) { el.innerHTML = '<p class="vacio">Cargando el calendario…</p>'; if (!cargando) recargarCalGym(); return; }
  el.innerHTML = html();
}

const nombreRutina = id => rutinas.find(r => r.id === id)?.nombre ?? (id ? id[0].toUpperCase() + id.slice(1) : 'Entreno');

// Racha: semanas seguidas (de lunes a domingo) con al menos un entreno. La semana en curso no rompe la racha si aún no has ido.
function racha(dias) {
  const semanas = new Set([...dias].map(lunesDe));
  let w = lunesDe(hoyISO()), n = 0;
  if (!semanas.has(w)) w = sumarDias(w, -7);
  while (semanas.has(w)) { n++; w = sumarDias(w, -7); }
  return n;
}

function html() {
  const hoy = hoyISO(), lunes = lunesDe(hoy);
  const porDia = new Map();
  for (const e of entrenos) { const l = porDia.get(e.fecha) || []; l.push(e); porDia.set(e.fecha, l); }
  const terminado = f => porDia.get(f)?.some(e => e.fin);
  const dias = new Set([...porDia.keys()].filter(terminado));
  const delAnio = [...dias].filter(f => f.startsWith(anio + '-')).length;
  const semana = [...dias].filter(f => f >= lunes && f <= sumarDias(lunes, 6)).length;
  const r = racha(dias);
  const hayAntes = [...dias].some(f => f < `${anio}-01-01`), hayDespues = anio < Number(hoy.slice(0, 4));
  const meses = Array.from({ length: 12 }, (_, m) => {
    const primero = `${anio}-${String(m + 1).padStart(2, '0')}-01`;
    const nDias = new Date(anio, m + 1, 0).getDate();
    const huecos = '<span class="cg-d cg-vacio"></span>'.repeat(diaSemana(primero) - 1);
    let celdas = '';
    for (let d = 1; d <= nDias; d++) {
      const f = `${anio}-${String(m + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
      const es = porDia.get(f), fin = es && terminado(f);
      const cl = `cg-d${es ? (fin ? ' si' : ' medias') : ''}${f === hoy ? ' hoy' : ''}`;
      celdas += es
        ? `<button type="button" class="${cl}" data-acc="cg-dia" data-f="${f}" aria-label="${d} de ${MESES[m]}: ${esc(es.map(x => nombreRutina(x.rutina)).join(' y '))}${fin ? '' : ', a medias'}"></button>`
        : `<span class="${cl}"${f === hoy ? ' aria-label="Hoy"' : ''}></span>`;
    }
    return `<div class="cg-mes"><p class="cg-nombre">${MESES_CORTOS[m]}</p><div class="cg-rejilla">${huecos}${celdas}</div></div>`;
  }).join('');
  return `<div class="tarjeta-cab cg-cab">
      <button type="button" class="flecha" data-acc="cg-anio" data-d="-1" aria-label="Año anterior" ${hayAntes ? '' : 'disabled'}>${flechaSVG(FLECHA_IZQ)}</button>
      <h2 class="cg-anio">${anio}</h2>
      <button type="button" class="flecha" data-acc="cg-anio" data-d="1" aria-label="Año siguiente" ${hayDespues ? '' : 'disabled'}>${flechaSVG(FLECHA_DER)}</button>
    </div>
    <p class="cg-cifras"><b>${num(delAnio)}</b> ${delAnio === 1 ? 'día' : 'días'} · racha <b>${num(r)}</b> ${r === 1 ? 'semana' : 'semanas'} · <b>${num(semana)}</b> esta semana</p>
    <div class="cg-meses">${meses}</div>`;
}

// ---------- Tocar un día: el entreno de ese día ----------
const duracion = (a, b) => {
  if (!a || !b) return null;
  const m = Math.round((Date.parse(b) - Date.parse(a)) / 6e4);
  return m <= 0 ? null : m < 60 ? `${m} min` : `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, '0')} min`;
};
const kgT = k => k == null || Number(k) === 0 ? '—' : num(k, 2);

async function abrirDia(f) {
  const es = entrenos.filter(e => e.fecha === f);
  if (!es.length) return;
  const dlg = document.getElementById('dlg'), d = deISO(f);
  const titulo = `${DIAS[(d.getDay() + 6) % 7]} ${d.getDate()} de ${MESES[d.getMonth()]}`;
  dlg.innerHTML = `<div class="form cg-ver"><h2>${esc(titulo)}</h2><p class="vacio">Cargando…</p></div>`;
  dlg.showModal();
  const series = await leer('series', { filtro: q => q.in('entreno', es.map(e => e.id)).order('orden').order('n'), cache: 'calgym:series' });
  if (!dlg.open) return;
  const bloques = es.map(e => {
    const mias = series.filter(s => s.entreno === e.id);
    const porEj = [];
    for (const s of mias) { let g = porEj.find(x => x.nombre === s.ejercicio); if (!g) porEj.push(g = { nombre: s.ejercicio, series: [] }); g.series.push(s); }
    const trabajo = mias.filter(s => s.tipo !== 'calentamiento');
    const vol = trabajo.reduce((t, s) => t + Number(s.kg || 0) * Number(s.reps || 0), 0);
    const dur = duracion(e.inicio, e.fin);
    const datos = [dur ?? (e.fin ? null : 'sin terminar'), `${trabajo.length} ${trabajo.length === 1 ? 'serie' : 'series'}`, vol ? `${num(vol)} kg` : null].filter(Boolean).join(' · ');
    return `<section class="cg-entreno">
      <h3>${esc(nombreRutina(e.rutina))}</h3>
      <p class="etiqueta">${esc(datos)}${e.fuente === 'hevy' ? ' · de Hevy' : ''}</p>
      ${porEj.length ? `<ol class="cg-ejs">${porEj.map(g => `<li><span class="cg-ej">${esc(g.nombre)}</span>
        <span class="cg-series">${g.series.map(s => `<span class="${s.tipo === 'calentamiento' ? 'tenue' : ''}">${kgT(s.kg)} × ${s.reps ?? '—'}${s.tipo === 'fallo' ? ' F' : ''}</span>`).join(' · ')}</span></li>`).join('')}</ol>`
        : '<p class="vacio">Sin series apuntadas.</p>'}
    </section>`;
  }).join('');
  dlg.innerHTML = `<div class="form cg-ver"><h2>${esc(titulo)}</h2>${bloques}
    <div class="form-botones"><span class="hueco"></span><button type="button" class="btn main" data-x="cerrar">Cerrar</button></div></div>`;
  dlg.querySelector('[data-x=cerrar]').addEventListener('click', () => dlg.close());
}

function alHacerClic(e) {
  const el = e.target.closest('button[data-acc]');
  if (!el || !el.dataset.acc.startsWith('cg-')) return;
  e.stopPropagation();   // que la pestaña de fuera no lo trate como suyo
  if (el.dataset.acc === 'cg-dia') abrirDia(el.dataset.f);
  else { anio += Number(el.dataset.d); repintar(); }
}
