// Pantalla «Gimnasio»: apuntar el entreno en directo desde el móvil, con una mano.
// No sale en las pestañas: se entra desde Hoy (bloque de gimnasio) o desde Plan › Entreno.
// - Elegir el día (rutinas: Empuje, Tirón, Pierna…), un ejercicio por pantalla.
// - Peso y repeticiones con ruedas; salen los de la última vez. Cada serie se guarda al momento (tabla series).
// - Al marcar una serie empieza la cuenta atrás del descanso. Al acabar, un resumen frente a la última vez.
// El entreno en curso se recuerda en el dispositivo: si se cierra la app, se sigue donde estabas.
import { leer, guardar, borrar, actualizar, quitarDeCola } from './datos.js';
import { hoyISO, deISO, DIAS, MESES_CORTOS, sumarDias } from './fechas.js';
import { esc, num, abrirFormulario, elegir, cabeceraGrande, flechaSVG, FLECHA_IZQ, FLECHA_DER } from './ui.js';
import { entrada } from './movimiento.js';

const CLAVE_SESION = 'app:gimnasio';            // entreno en curso
const CLAVE_DESCANSO = 'app:gimnasio:descanso'; // cuenta atrás en curso (sigue aunque se bloquee la pantalla)
const ALTO = 64;                                 // alto de cada número de la rueda (px)

let raiz = null;
let rutinas = [], ejercicios = new Map(), entrenos = [], historial = [], hechas = [];
let ses = null;          // { id, rutina, nombre, inicio, lista: [nombres], i }
let vista = 'elegir';    // 'elegir' | 'entreno' | 'resumen'
let valores = { kg: 0, reps: 8, tipo: 'normal' };
let descanso = null;     // { fin, total, avisado }
let resumen = null, sugerida = null, bloqueo = null, audio = null;

const leerLocal = (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } };
const escribirLocal = (k, v) => { try { v == null ? localStorage.removeItem(k) : localStorage.setItem(k, JSON.stringify(v)); } catch { /* sin espacio */ } };

// ---------- Formatos ----------
const kgTxt = k => k == null || Number(k) === 0 ? 'sin peso' : `${num(k, 2)} kg`;
const kgCorto = k => k == null || Number(k) === 0 ? '—' : num(k, 2);
const serieTxt = s => `${kgCorto(s.kg)} × ${s.reps ?? '—'}`;
const fechaCorta = iso => { const d = deISO(iso); return `${DIAS[(d.getDay() + 6) % 7].slice(0, 3)} ${d.getDate()} ${MESES_CORTOS[d.getMonth()]}`; };
const hace = iso => { const n = Math.round((deISO(hoyISO()) - deISO(iso)) / 864e5); return n <= 0 ? 'hoy' : n === 1 ? 'ayer' : `hace ${n} días`; };
const reloj = s => { s = Math.max(0, Math.ceil(s)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };
const duracion = ms => { const m = Math.round(ms / 6e4); return m < 60 ? `${m} min` : `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, '0')} min`; };
const e1rm = s => Number(s.kg || 0) * (1 + Number(s.reps || 0) / 30);
const deTrabajo = s => s.tipo !== 'calentamiento';

// ---------- Entrar ----------
export async function montar(el) {
  raiz = el;
  raiz.addEventListener('click', alHacerClic);
  raiz.addEventListener('scroll', alGirar, true);   // las ruedas (el scroll no sube: se escucha en captura)
  raiz.addEventListener('keydown', alTeclear);
  setInterval(tic, 250);
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && ses && !raiz.hidden) mantenerPantalla(true); });
  await refrescar();
  entrada(raiz);
}

// Desde Hoy o Plan: propone una rutina (si no hay un entreno a medias)
export function sugerir(rutinaId) {
  sugerida = rutinaId || null;
  if (!leerLocal(CLAVE_SESION, null)) { resumen = null; vista = 'elegir'; }
}
export const enCurso = () => leerLocal(CLAVE_SESION, null);

export async function refrescar() {
  if (!raiz) return;
  ses = leerLocal(CLAVE_SESION, null);
  descanso = leerLocal(CLAVE_DESCANSO, null);
  const [rts, ejs, ens] = await Promise.all([
    leer('rutinas', { orden: 'orden' }),
    leer('ejercicios'),
    leer('entrenos', { filtro: q => q.gte('fecha', sumarDias(hoyISO(), -400)), orden: 'fecha', cache: 'entrenos' }),
  ]);
  rutinas = rts.map(r => ({ ...r, ejercicios: Array.isArray(r.ejercicios) ? r.ejercicios : [] }));
  ejercicios = new Map(ejs.map(e => [e.nombre, e]));
  entrenos = ens;
  if (ses) { await cargarSeries(); if (vista !== 'resumen') vista = 'entreno'; prellenar(); mantenerPantalla(true); }
  else if (vista === 'entreno') vista = 'elegir';
  pintar();
}

// Series de los ejercicios del entreno: las de hoy y las de otras veces (para «la última vez»)
async function cargarSeries() {
  const lista = [...new Set(ses.lista)];
  const filas = await leer('series', {
    filtro: q => q.in('ejercicio', lista).order('hecha', { ascending: false }).limit(900),
    cache: 'series:' + ses.rutina,
  });
  hechas = filas.filter(s => s.entreno === ses.id).sort((a, b) => a.hecha < b.hecha ? -1 : 1);
  historial = filas.filter(s => s.entreno !== ses.id);
}

// La última vez que se hizo un ejercicio: sus series en orden y la fecha
function ultimaVez(nombre) {
  const mias = historial.filter(s => s.ejercicio === nombre);
  if (!mias.length) return { series: [], fecha: null };
  const ult = mias.reduce((a, b) => a.hecha > b.hecha ? a : b).entreno;
  const series = mias.filter(s => s.entreno === ult).sort((a, b) => a.n - b.n);
  return { series, fecha: entrenos.find(e => e.id === ult)?.fecha ?? series[0].hecha.slice(0, 10) };
}
const deHoy = nombre => hechas.filter(s => s.ejercicio === nombre).sort((a, b) => a.n - b.n);
const planDe = nombre => rutinas.find(r => r.id === ses?.rutina)?.ejercicios.find(e => e.nombre === nombre) ?? null;

// Descanso de un ejercicio: el de la rutina («90 s», «2 min»), si no el del ejercicio, si no 2 minutos
function segundosDescanso(nombre) {
  const t = String(planDe(nombre)?.descanso || '').replace(',', '.');
  const m = t.match(/([\d.]+)\s*(min|m|')?/);
  if (m) return Math.round(Number(m[1]) * (m[2] ? 60 : 1));
  return Number(ejercicios.get(nombre)?.descanso_seg) || 120;
}

// Lo que sale en las ruedas para la siguiente serie: la misma serie de la última vez;
// si hoy ya has subido el peso, se mantiene el de hoy
function prellenar() {
  const nombre = ses.lista[ses.i];
  const hoy = deHoy(nombre), ult = ultimaVez(nombre).series, k = hoy.length;
  const ref = ult[k] ?? hoy.at(-1) ?? ult.at(-1);
  const tipo = ult[k]?.tipo === 'calentamiento' && !hoy.some(deTrabajo) ? 'calentamiento' : 'normal';
  let kg = Number(ref?.kg ?? 0);
  const ultimaHoy = hoy.filter(deTrabajo).at(-1);
  if (tipo === 'normal' && ultimaHoy && Number(ultimaHoy.kg ?? 0) > kg) kg = Number(ultimaHoy.kg);
  valores = { kg, reps: Number(ref?.reps ?? 8), tipo };
}

// ---------- Pintar ----------
function pintar() {
  if (vista === 'resumen' && resumen) raiz.innerHTML = pantallaResumen();
  else if (vista === 'entreno' && ses) raiz.innerHTML = pantallaEntreno();
  else raiz.innerHTML = pantallaElegir();
  colocarRuedas();
}

function pantallaElegir() {
  const ultima = r => entrenos.filter(e => e.rutina === r.id).reduce((a, e) => !a || e.fecha > a ? e.fecha : a, null);
  // Te toca: la que propone Hoy; si no, la que hace más tiempo que no haces
  const toca = sugerida && rutinas.some(r => r.id === sugerida) ? sugerida
    : [...rutinas].sort((a, b) => (ultima(a) ?? '') < (ultima(b) ?? '') ? -1 : 1)[0]?.id;
  return `<div class="pagina gym">
    ${cabeceraGrande('Gimnasio', 'elige el día')}
    ${ses ? `<button type="button" class="tarjeta gym-rutina en-curso" data-acc="seguir">
      <span class="etiqueta">Entreno a medias</span><span class="gym-r-nombre">Seguir con ${esc(ses.nombre)}</span>
      <span class="etiqueta">${hechas.length} ${hechas.length === 1 ? 'serie' : 'series'} · empezaste ${duracion(Date.now() - new Date(ses.inicio))} antes</span></button>` : ''}
    ${rutinas.length ? rutinas.map(r => {
      const u = ultima(r);
      return `<button type="button" class="tarjeta gym-rutina${r.id === toca && !ses ? ' toca' : ''}" data-acc="empezar" data-id="${esc(r.id)}">
        ${r.id === toca && !ses ? '<span class="etiqueta cereza">Te toca</span>' : ''}
        <span class="gym-r-nombre">${esc(r.nombre)}</span>
        <span class="etiqueta">${r.ejercicios.length} ${r.ejercicios.length === 1 ? 'ejercicio' : 'ejercicios'}${u ? ` · última vez ${fechaCorta(u)} (${hace(u)})` : ''}</span>
      </button>`;
    }).join('') : '<section class="tarjeta"><p class="vacio">Aún no hay rutinas. Créalas en Plan › Entreno o pídele a Claude que las pase a Supabase.</p></section>'}
    <div class="acciones"><button type="button" class="enlace" data-acc="salir">Volver a Hoy</button></div>
  </div>`;
}

function pantallaEntreno() {
  const nombre = ses.lista[ses.i], plan = planDe(nombre);
  const hoy = deHoy(nombre), ult = ultimaVez(nombre);
  const paso = Number(ejercicios.get(nombre)?.paso_kg) || 2.5;
  const objetivo = plan ? [`${plan.series} ${plan.series === 1 ? 'serie' : 'series'}`, plan.reps && `${plan.reps} reps`].filter(Boolean).join(' · ') : 'fuera de la rutina';
  const filasHoy = hoy.map((s, i) => {
    const antes = ult.series[i];
    let cambio = '';
    if (antes && deTrabajo(s)) {
      const dk = Number(s.kg ?? 0) - Number(antes.kg ?? 0), dr = (s.reps ?? 0) - (antes.reps ?? 0);
      cambio = dk > 0 ? `+${num(dk, 2)} kg` : dk < 0 ? `−${num(-dk, 2)} kg` : dr > 0 ? `+${dr} reps` : dr < 0 ? `−${-dr} reps` : 'igual';
    }
    const sube = cambio.startsWith('+');
    return `<li class="gym-serie${s.tipo !== 'normal' ? ' ' + s.tipo : ''}">
      <span class="gym-n">${s.tipo === 'calentamiento' ? 'C' : s.tipo === 'fallo' ? 'F' : i + 1 - hoy.slice(0, i).filter(x => x.tipo === 'calentamiento').length}</span>
      <span class="gym-sv">${kgCorto(s.kg)} <small>kg</small> × ${s.reps ?? '—'}</span>
      <span class="gym-cambio${sube ? ' sube' : ''}">${cambio}</span>
      <button type="button" class="gym-x" data-acc="borrar-serie" data-id="${esc(s.id)}" aria-label="Borrar la serie ${i + 1}">×</button></li>`;
  }).join('');
  const nSig = hoy.length + 1, quedan = plan ? Math.max(0, plan.series - hoy.filter(deTrabajo).length) : null;
  const cuenta = descanso ? (descanso.fin - Date.now()) / 1000 : 0;
  return `<div class="gym gym-entreno">
    <header class="gym-cab">
      <button type="button" class="enlace" data-acc="salir-entreno">Salir</button>
      <p class="etiqueta"><span class="cereza">●</span> ${esc(ses.nombre)} · <span id="gym-tiempo">${duracion(Date.now() - new Date(ses.inicio))}</span></p>
      <button type="button" class="enlace" data-acc="terminar">Terminar</button>
    </header>
    <nav class="gym-pasos" aria-label="Ejercicios">
      <button type="button" class="flecha" data-acc="ej" data-d="-1" aria-label="Ejercicio anterior" ${ses.i === 0 ? 'disabled' : ''}>${flechaSVG(FLECHA_IZQ)}</button>
      <button type="button" class="gym-cuantos" data-acc="lista">Ejercicio ${ses.i + 1} de ${ses.lista.length}</button>
      <button type="button" class="flecha" data-acc="ej" data-d="1" aria-label="Ejercicio siguiente" ${ses.i >= ses.lista.length - 1 ? 'disabled' : ''}>${flechaSVG(FLECHA_DER)}</button>
    </nav>
    <h1 class="gym-ej">${esc(nombre)}</h1>
    <p class="etiqueta">${esc(objetivo)}${quedan === 0 ? ' · <span class="cereza">hecho</span>' : ''}</p>
    <p class="gym-ultima">${ult.series.length
      ? `<span class="etiqueta">La última vez · ${fechaCorta(ult.fecha)}</span><span>${ult.series.map(s => `<span class="${s.tipo === 'calentamiento' ? 'tenue' : ''}">${serieTxt(s)}</span>`).join(' · ')}</span>`
      : '<span class="etiqueta">Primera vez con este ejercicio</span>'}</p>
    ${hoy.length ? `<ol class="gym-hoy">${filasHoy}</ol>` : ''}
    <div class="gym-abajo">
    <div class="gym-ruedas">
      ${rueda('kg', valoresKg(paso), valores.kg, kgCorto, 'Peso en kilos')}
      <span class="gym-por" aria-hidden="true">×</span>
      ${rueda('reps', Array.from({ length: 61 }, (_, i) => i), valores.reps, v => String(v), 'Repeticiones')}
    </div>
    <div class="gym-ruedas-et" aria-hidden="true"><span>kilos</span><span></span><span>reps</span></div>
    <div class="seg gym-tipo" role="group" aria-label="Tipo de serie">
      ${[['normal', 'Normal'], ['calentamiento', 'Calentamiento'], ['fallo', 'Al fallo']].map(([v, t]) => `<button type="button" data-acc="tipo" data-v="${v}" aria-pressed="${valores.tipo === v}">${t}</button>`).join('')}
    </div>
      <div class="gym-descanso" id="gym-descanso" ${descanso ? '' : 'hidden'} role="timer" aria-live="off">
        <span class="gym-desc-txt"><span class="etiqueta">Descanso</span>
        <span class="gym-cuenta" id="gym-cuenta">${cuenta > 0 ? reloj(cuenta) : '¡Vamos!'}</span></span>
        <span class="gym-desc-bot">
          <button type="button" class="boton peq" data-acc="descanso" data-d="-15">−15 s</button>
          <button type="button" class="boton peq" data-acc="descanso" data-d="15">+15 s</button>
          <button type="button" class="boton peq" data-acc="descanso" data-d="0">Saltar</button>
        </span>
      </div>
      <button type="button" class="boton principal-b gym-hecha" data-acc="serie">Serie hecha<span class="gym-hecha-n"> · ${valores.tipo === 'calentamiento' ? 'calentamiento' : `${nSig}ª`}</span></button>
      ${quedan === 0 && ses.i < ses.lista.length - 1 ? `<button type="button" class="enlace gym-sig" data-acc="ej" data-d="1">Siguiente: ${esc(ses.lista[ses.i + 1])} ›</button>` : ''}
    </div>
  </div>`;
}

// Valores de la rueda de kilos: de 0 a lo que haga falta, con el paso del ejercicio (y el valor actual aunque no caiga en el paso)
function valoresKg(paso) {
  const tope = Math.max(150, Math.ceil((valores.kg * 1.6) / paso) * paso);
  const vs = [];
  for (let v = 0; v <= tope + 1e-9; v = +(v + paso).toFixed(2)) vs.push(v);
  if (!vs.includes(valores.kg)) { vs.push(valores.kg); vs.sort((a, b) => a - b); }
  return vs;
}

function rueda(nombre, vals, actual, fmt, etiqueta) {
  return `<div class="rueda" data-rueda="${nombre}" tabindex="0" role="spinbutton" aria-label="${esc(etiqueta)}" aria-valuenow="${actual}" aria-valuetext="${esc(fmt(actual))}">
    <div class="rueda-lista">${vals.map(v => `<button type="button" class="rueda-v${v === actual ? ' sel' : ''}" data-acc="rueda-v" data-v="${v}" tabindex="-1">${esc(fmt(v))}</button>`).join('')}</div>
  </div>`;
}

function colocarRuedas() {
  raiz.querySelectorAll('.rueda').forEach(r => {
    const i = [...r.querySelectorAll('.rueda-v')].findIndex(b => b.classList.contains('sel'));
    r.scrollTop = Math.max(0, i) * ALTO;
  });
}

// Al girar una rueda: cuando se para, el número del centro es el elegido
const paradas = new WeakMap();
function alGirar(e) {
  const r = e.target.closest?.('.rueda');
  if (!r) return;
  clearTimeout(paradas.get(r));
  marcarCentro(r);
  paradas.set(r, setTimeout(() => elegirDeRueda(r), 110));
}
function marcarCentro(r) {
  const bs = r.querySelectorAll('.rueda-v'), i = Math.min(bs.length - 1, Math.max(0, Math.round(r.scrollTop / ALTO)));
  bs.forEach((b, j) => b.classList.toggle('sel', j === i));
  return bs[i];
}
function elegirDeRueda(r) {
  const b = marcarCentro(r);
  if (!b) return;
  const v = Number(b.dataset.v);
  valores[r.dataset.rueda] = v;
  r.setAttribute('aria-valuenow', v);
  r.setAttribute('aria-valuetext', b.textContent);
}
function alTeclear(e) {
  const r = e.target.closest?.('.rueda');
  if (!r || !['ArrowUp', 'ArrowDown'].includes(e.key)) return;
  e.preventDefault();
  r.scrollBy({ top: e.key === 'ArrowDown' ? ALTO : -ALTO });
}

function pantallaResumen() {
  const { nombre, ms, filas, series, volumen, volAntes, volComparable } = resumen;
  // % de kilos movidos frente a la última vez, solo con los ejercicios que ya habías hecho
  const pct = volAntes ? Math.round(100 * (volComparable - volAntes) / volAntes) : null;
  return `<div class="pagina gym">
    ${cabeceraGrande('Hecho', `${esc(nombre)} · ${duracion(ms)}`)}
    <section class="tarjeta ap">
      <div class="cifras-3">
        <div><p class="cifra-semana">${series}</p><p class="etiqueta">series</p></div>
        <div><p class="cifra-semana">${num(volumen)}</p><p class="etiqueta">kg movidos</p></div>
        <div><p class="cifra-semana gym-pct${pct > 0 ? ' cereza' : ''}">${pct == null ? '—' : (pct > 0 ? '+' : pct < 0 ? '−' : '') + Math.abs(pct) + '\u00a0%'}</p><p class="etiqueta">frente a la última vez</p></div>
      </div>
    </section>
    <section class="tarjeta ap">
      <div class="tarjeta-cab"><h2>Frente a la última vez</h2></div>
      <ul class="gym-resumen">${filas.map(f => `<li>
        <span class="gym-r-ej">${esc(f.nombre)}${f.record ? ' <span class="tipo-pill t-examen">mejor marca</span>' : ''}</span>
        <span class="gym-r-hoy">${esc(f.hoy)}</span>
        <span class="gym-cambio${f.sube ? ' sube' : ''}">${esc(f.cambio)}</span>
      </li>`).join('')}</ul>
      <p class="etiqueta">Se compara tu mejor serie de cada ejercicio (más peso; con el mismo peso, más repeticiones).</p>
    </section>
    <div class="acciones"><button type="button" class="boton principal-b" data-acc="salir">Volver a Hoy</button>
      <button type="button" class="boton" data-acc="otra">Ver los días</button></div>
  </div>`;
}

// ---------- Cuenta atrás ----------
function tic() {
  if (!raiz || raiz.hidden || vista !== 'entreno' || !ses) return;
  const t = raiz.querySelector('#gym-tiempo');
  if (t) t.textContent = duracion(Date.now() - new Date(ses.inicio));
  if (!descanso) return;
  const s = (descanso.fin - Date.now()) / 1000;
  const c = raiz.querySelector('#gym-cuenta');
  if (c) c.textContent = s > 0 ? reloj(s) : '¡Vamos!';
  raiz.querySelector('#gym-descanso')?.classList.toggle('acabado', s <= 0);
  if (s <= 0 && !descanso.avisado) {
    descanso.avisado = true;
    escribirLocal(CLAVE_DESCANSO, descanso);
    navigator.vibrate?.([300, 120, 300]);
    pitido();
  }
  if (s < -20) { descanso = null; escribirLocal(CLAVE_DESCANSO, null); raiz.querySelector('#gym-descanso')?.setAttribute('hidden', ''); }
}

// Dos pitidos cortos al acabar el descanso (el audio se activa con el primer toque, como exige el iPhone)
function pitido() {
  if (!audio) return;
  const t0 = audio.currentTime;
  [0, 0.22].forEach(d => {
    const o = audio.createOscillator(), g = audio.createGain();
    o.frequency.value = 880; o.connect(g); g.connect(audio.destination);
    g.gain.setValueAtTime(0.0001, t0 + d); g.gain.exponentialRampToValueAtTime(0.3, t0 + d + 0.02); g.gain.exponentialRampToValueAtTime(0.0001, t0 + d + 0.16);
    o.start(t0 + d); o.stop(t0 + d + 0.18);
  });
}
function activarAudio() {
  try { audio ??= new (window.AudioContext || window.webkitAudioContext)(); if (audio.state === 'suspended') audio.resume(); } catch { audio = null; }
}

// Que la pantalla no se apague durante el entreno (si el móvil lo permite)
async function mantenerPantalla(si) {
  try {
    if (si && !bloqueo && 'wakeLock' in navigator) { bloqueo = await navigator.wakeLock.request('screen'); bloqueo.addEventListener('release', () => { bloqueo = null; }); }
    if (!si && bloqueo) { await bloqueo.release(); bloqueo = null; }
  } catch { bloqueo = null; }
}

// ---------- Acciones ----------
async function empezar(id) {
  const r = rutinas.find(x => x.id === id);
  if (!r) return;
  if (!r.ejercicios.length && !confirm(`${r.nombre} no tiene ejercicios todavía. ¿Empezar igualmente y añadirlos sobre la marcha?`)) return;
  const inicio = new Date().toISOString();
  ses = { id: 'app-' + Date.now().toString(36), rutina: r.id, nombre: r.nombre, inicio, lista: r.ejercicios.map(e => e.nombre), i: 0 };
  guardar('entrenos', { id: ses.id, fecha: hoyISO(), rutina: r.id, inicio, fuente: 'app' });
  escribirLocal(CLAVE_SESION, ses);
  activarAudio();
  await cargarSeries();
  if (!ses.lista.length) { pintar(); otroEjercicio(); return; }
  vista = 'entreno';
  prellenar();
  mantenerPantalla(true);
  pintar();
}

function serieHecha() {
  activarAudio();
  const nombre = ses.lista[ses.i];
  if (!nombre) return;
  const fila = {
    id: `${ses.id}-${Date.now().toString(36)}`, entreno: ses.id, ejercicio: nombre, orden: ses.i,
    n: deHoy(nombre).length, tipo: valores.tipo, kg: valores.kg > 0 ? valores.kg : null, reps: valores.reps, hecha: new Date().toISOString(),
  };
  hechas.push(fila);
  guardar('series', fila);   // al momento (si no hay conexión, se queda en la cola y se envía después)
  const seg = valores.tipo === 'calentamiento' ? Math.min(60, segundosDescanso(nombre)) : segundosDescanso(nombre);
  descanso = { fin: Date.now() + seg * 1000, total: seg, avisado: false };
  escribirLocal(CLAVE_DESCANSO, descanso);
  navigator.vibrate?.(25);
  prellenar();
  pintar();
}

function cambiarEjercicio(d) {
  const i = Math.min(ses.lista.length - 1, Math.max(0, ses.i + d));
  if (i === ses.i) return;
  ses.i = i;
  escribirLocal(CLAVE_SESION, ses);
  prellenar();
  pintar();
}

function listaEjercicios() {
  abrirFormulario({
    titulo: 'Ir a un ejercicio',
    campos: [{ nombre: 'ej', etiqueta: 'Ejercicio', tipo: 'select', valor: String(ses.i),
      opciones: ses.lista.map((n, i) => [String(i), `${i + 1}. ${n}${deHoy(n).length ? ` (${deHoy(n).length} hechas)` : ''}`]) }],
    alGuardar: v => cambiarEjercicio(Number(v.ej) - ses.i),
  });
}

function otroEjercicio() {
  const fuera = [...ejercicios.keys()].filter(n => !ses.lista.includes(n)).sort((a, b) => a.localeCompare(b, 'es'));
  abrirFormulario({
    titulo: 'Añadir un ejercicio',
    campos: [
      { nombre: 'lista', etiqueta: 'De los que ya has hecho', tipo: 'select', valor: '', opciones: [['', '—'], ...fuera.map(n => [n, n])] },
      { nombre: 'nuevo', etiqueta: 'O escribe uno nuevo', valor: '' },
    ],
    alGuardar: async v => {
      const nombre = (v.nuevo || v.lista || '').trim();
      if (!nombre) return;
      ses.lista.push(nombre);
      ses.i = ses.lista.length - 1;
      escribirLocal(CLAVE_SESION, ses);
      if (!ejercicios.has(nombre)) {
        const fila = { id: nombre.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'ej-' + Date.now().toString(36), nombre, paso_kg: 2.5, descanso_seg: 120 };
        ejercicios.set(nombre, fila);
        guardar('ejercicios', fila);
      }
      await cargarSeries();
      vista = 'entreno';
      prellenar();
      pintar();
    },
  });
}

// «Salir» en pleno entreno: dejarlo a medias, terminarlo o tirarlo
async function salirDelEntreno() {
  const n = hechas.length;
  const v = await elegir({
    titulo: `Salir de ${ses.nombre}`,
    texto: `Llevas ${n} ${n === 1 ? 'serie apuntada' : 'series apuntadas'} y ${duracion(Date.now() - new Date(ses.inicio))}.`,
    opciones: [
      { valor: 'pausar', texto: 'Pausar', detalle: 'Sales y lo sigues luego desde Hoy' },
      { valor: 'terminar', texto: 'Terminar y guardar', detalle: 'Ves el resumen frente a la última vez', clase: 'main' },
      { valor: 'descartar', texto: 'Descartar', detalle: 'Se borra el entreno y sus series', clase: 'peligro' },
    ],
  });
  if (v === 'pausar') { mantenerPantalla(false); window.dispatchEvent(new CustomEvent('ir-pestana', { detail: 'hoy' })); }
  else if (v === 'terminar') terminar(true);
  else if (v === 'descartar') descartar();
}

// Borra el entreno aquí y en Supabase (sus series se borran con él). Lo pendiente de enviar de este entreno se quita de la cola.
function descartar(preguntar = true) {
  const n = hechas.length;
  if (preguntar && !confirm(`¿Descartar ${ses.nombre}?${n ? ` Se borrarán sus ${n} ${n === 1 ? 'serie' : 'series'}, también en Supabase.` : ''} No se puede deshacer.`)) return;
  const id = ses.id;
  quitarDeCola(x => (x.tabla === 'series' && x.fila.entreno === id) || (x.tabla === 'entrenos' && x.fila.id === id && x.op !== 'borrar'));
  borrar('entrenos', { id });
  window.dispatchEvent(new CustomEvent('entreno-terminado'));   // el calendario del gimnasio se recarga
  historial = historial.filter(s => s.entreno !== id);
  hechas = [];
  cerrarSesion();
  vista = 'elegir';
  pintar();
}

function terminar(yaElegido = false) {
  const nTrabajo = hechas.filter(deTrabajo).length;
  if (!hechas.length) {
    if (!confirm('No has apuntado ninguna serie. ¿Descartar este entreno?')) return;
    descartar(false);
    return;
  }
  if (!yaElegido && !confirm(`¿Terminar ${ses.nombre}? Llevas ${nTrabajo} ${nTrabajo === 1 ? 'serie' : 'series'}.`)) return;
  const fin = new Date().toISOString();
  actualizar('entrenos', { id: ses.id, fin });
  window.dispatchEvent(new CustomEvent('entreno-terminado'));
  resumen = calcularResumen(Date.parse(fin) - Date.parse(ses.inicio));
  cerrarSesion();
  vista = 'resumen';
  pintar();
  window.scrollTo(0, 0);
}

function cerrarSesion() {
  ses = null; descanso = null;
  escribirLocal(CLAVE_SESION, null); escribirLocal(CLAVE_DESCANSO, null);
  mantenerPantalla(false);
}

// Lo de hoy frente a la última vez, ejercicio a ejercicio
function calcularResumen(ms) {
  const mejor = ss => ss.filter(deTrabajo).sort((a, b) => Number(b.kg ?? 0) - Number(a.kg ?? 0) || (b.reps ?? 0) - (a.reps ?? 0))[0];
  const vol = ss => ss.filter(deTrabajo).reduce((t, s) => t + Number(s.kg ?? 0) * Number(s.reps ?? 0), 0);
  const nombres = [...new Set(hechas.map(s => s.ejercicio))];
  let volAntes = 0, comparable = 0;
  const filas = nombres.map(nombre => {
    const hoy = deHoy(nombre), ult = ultimaVez(nombre).series, a = mejor(hoy), b = mejor(ult);
    if (ult.length) { volAntes += vol(ult); comparable += vol(hoy); }
    let cambio = 'nuevo', sube = false;
    if (a && b) {
      const dk = Number(a.kg ?? 0) - Number(b.kg ?? 0), dr = (a.reps ?? 0) - (b.reps ?? 0);
      if (dk) { cambio = `${dk > 0 ? '+' : '−'}${num(Math.abs(dk), 2)} kg`; sube = dk > 0; }
      else if (dr) { cambio = `${dr > 0 ? '+' : '−'}${Math.abs(dr)} ${Math.abs(dr) === 1 ? 'rep' : 'reps'}`; sube = dr > 0; }
      else cambio = 'igual';
    } else if (!a) cambio = 'solo calentamiento';
    const antes = Math.max(0, ...historial.filter(s => s.ejercicio === nombre && deTrabajo(s)).map(e1rm));
    const record = Boolean(a && antes && e1rm(a) > antes);
    return { nombre, hoy: a ? (a.kg ? `${num(a.kg, 2)} kg × ${a.reps ?? '—'}` : `${a.reps ?? '—'} reps`) : '—', cambio, sube, record };
  });
  return { nombre: ses.nombre, ms, filas, series: hechas.filter(deTrabajo).length, volumen: Math.round(hechas.filter(deTrabajo).reduce((t, s) => t + Number(s.kg ?? 0) * Number(s.reps ?? 0), 0)),
    volAntes, volComparable: comparable };
}

function alHacerClic(e) {
  const el = e.target.closest('button[data-acc]');
  if (!el) return;
  const { acc, id } = el.dataset;
  switch (acc) {
    case 'empezar': empezar(id); break;
    case 'seguir': vista = 'entreno'; prellenar(); mantenerPantalla(true); pintar(); break;
    case 'salir': window.dispatchEvent(new CustomEvent('ir-pestana', { detail: 'hoy' })); break;
    case 'otra': resumen = null; vista = 'elegir'; pintar(); break;
    case 'serie': serieHecha(); break;
    case 'ej': cambiarEjercicio(Number(el.dataset.d)); break;
    case 'lista': listaEjercicios(); break;
    case 'terminar': terminar(); break;
    case 'salir-entreno': salirDelEntreno(); break;
    case 'tipo': valores.tipo = el.dataset.v; pintar(); break;
    case 'rueda-v': el.closest('.rueda').scrollTo({ top: [...el.parentNode.children].indexOf(el) * ALTO, behavior: 'smooth' }); break;
    case 'descanso': {
      const d = Number(el.dataset.d);
      if (!descanso) break;
      if (d === 0) { descanso = null; escribirLocal(CLAVE_DESCANSO, null); raiz.querySelector('#gym-descanso')?.setAttribute('hidden', ''); break; }
      descanso.fin = Math.max(Date.now(), descanso.fin + d * 1000);
      descanso.avisado = false;
      escribirLocal(CLAVE_DESCANSO, descanso);
      tic();
      break;
    }
    case 'borrar-serie': {
      const s = hechas.find(x => x.id === id);
      if (!s || !confirm(`¿Borrar la serie ${serieTxt(s)}?`)) break;
      hechas = hechas.filter(x => x.id !== id);
      borrar('series', { id });
      prellenar();
      pintar();
      break;
    }
  }
}
