// Pantalla «Gimnasio»: apuntar el entreno en directo, estilo Hevy.
// - Todos los ejercicios en una lista: «/01 NOMBRE» y filas Serie · Anterior · kg · Reps · ✓, en el orden que quieras.
// - Cada ✓ guarda la serie al momento en Supabase (tabla series); quitar el ✓ la borra. Si cambias kg o reps de una
//   serie ya marcada, se vuelve a guardar. Vacío = lo de la última vez (lo que sale en gris).
// - Al marcar una serie empieza el descanso, en una barra fina abajo. Al acabar, un resumen frente a la última vez.
// No sale en las pestañas: se entra desde Hoy (bloque de gimnasio) o desde Plan › Entreno.
// El entreno en curso se recuerda en el dispositivo: si se cierra la app, se sigue donde estabas.
import { leer, guardar, borrar, actualizar, quitarDeCola } from './datos.js';
import { hoyISO, deISO, DIAS, MESES_CORTOS, sumarDias } from './fechas.js';
import { esc, num, elegir, cabeceraGrande } from './ui.js';
import { sinTildes } from './resumen.js';
import { entrada } from './movimiento.js';

const CLAVE_SESION = 'app:gimnasio';            // entreno en curso
const CLAVE_DESCANSO = 'app:gimnasio:descanso'; // cuenta atrás (sigue aunque se bloquee la pantalla)
const FL = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12h14M13 6l6 6-6 6"/></svg>';

let raiz = null;
let rutinas = [], ejercicios = new Map(), entrenos = [], historial = [];
// ses = { id, rutina, nombre, inicio, ejercicios: [{ nombre, filas: [{ tipo, kg, reps, id, hecha }] }] }
// (id de la fila = id de su serie en Supabase si está marcada; null si no)
let ses = null;
let vista = 'elegir';    // 'elegir' | 'entreno' | 'resumen'
let descanso = null;     // { fin, total, avisado }
let resumen = null, sugerida = null, bloqueo = null, audio = null;
let recien = null;        // «i-j» de la serie que se acaba de marcar (para su animación)

const leerLocal = (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } };
const escribirLocal = (k, v) => { try { v == null ? localStorage.removeItem(k) : localStorage.setItem(k, JSON.stringify(v)); } catch { /* sin espacio */ } };
const guardarSes = () => escribirLocal(CLAVE_SESION, ses);

// ---------- Formatos ----------
const kgN = v => { const n = Number(String(v ?? '').replace(',', '.')); return Number.isFinite(n) ? n : 0; };   // «62,5» → 62.5
const kgCorto = k => k == null || Number(k) === 0 ? '—' : num(k, 2);
const serieTxt = s => `${kgCorto(s.kg)} × ${s.reps ?? '—'}`;
const fechaCorta = iso => { const d = deISO(iso); return `${DIAS[(d.getDay() + 6) % 7].slice(0, 3)} ${d.getDate()} ${MESES_CORTOS[d.getMonth()]}`; };
const hace = iso => { const n = Math.round((deISO(hoyISO()) - deISO(iso)) / 864e5); return n <= 0 ? 'hoy' : n === 1 ? 'ayer' : `hace ${n} días`; };
const reloj = s => { s = Math.max(0, Math.ceil(s)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };
const hms = ms => { const s = Math.max(0, Math.floor(ms / 1000)); return `${Math.floor(s / 3600)}:${String(Math.floor(s / 60) % 60).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`; };
const duracion = ms => { const m = Math.round(ms / 6e4); return m < 60 ? `${m} min` : `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, '0')} min`; };
const n2 = i => '/' + String(i + 1).padStart(2, '0');
const e1rm = s => Number(s.kg || 0) * (1 + Number(s.reps || 0) / 30);
const deTrabajo = s => s.tipo !== 'calentamiento';

// ---------- Entrar ----------
export async function montar(el) {
  raiz = el;
  raiz.addEventListener('click', alHacerClic);
  raiz.addEventListener('input', alEscribir);
  raiz.addEventListener('change', alCambiar);
  raiz.addEventListener('keydown', e => {   // «Intro» en kg salta a reps; en reps marca la serie
    const c = e.target.dataset?.c;
    if (e.key !== 'Enter' || !c) return;
    e.preventDefault();
    if (c === 'kg') raiz.querySelector(`input[data-i="${e.target.dataset.i}"][data-j="${e.target.dataset.j}"][data-c="reps"]`)?.focus();
    else { e.target.blur(); marcar(Number(e.target.dataset.i), Number(e.target.dataset.j)); }
  });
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
  if (document.activeElement?.closest?.('#p-gimnasio input')) return;   // no repintar mientras escribes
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
  if (ses) {
    // Entreno empezado con la versión anterior (un ejercicio por pantalla): se pasa a la lista
    const migrar = !Array.isArray(ses.ejercicios);
    if (migrar) { ses.ejercicios = (ses.lista || []).map(nombre => ({ nombre, filas: [] })); delete ses.lista; delete ses.i; }
    const hechas = await cargarSeries();
    // Series de este entreno que están en Supabase y no aquí (otro dispositivo, versión anterior): se añaden marcadas
    for (const s of hechas) {
      if (ses.ejercicios.some(e => e.filas.some(f => f.id === s.id))) continue;
      let e = ses.ejercicios.find(x => x.nombre === s.ejercicio);
      if (!e) ses.ejercicios.push(e = { nombre: s.ejercicio, filas: [] });
      e.filas.push({ tipo: s.tipo, kg: s.kg == null ? '' : String(s.kg).replace('.', ','), reps: s.reps == null ? '' : String(s.reps), id: s.id, hecha: s.hecha });
    }
    if (migrar) for (const e of ses.ejercicios) {
      const objetivo = Math.max(ultimaVez(e.nombre).series.length, Number(planDe(e.nombre)?.series) || 0, 1);
      while (e.filas.length < objetivo) e.filas.push(filaVacia(e.nombre, e.filas.length));
    }
    guardarSes();
    if (vista !== 'resumen') vista = 'entreno';
    mantenerPantalla(true);
  } else if (vista === 'entreno') vista = 'elegir';
  pintar();
}

// Series de los ejercicios del entreno: devuelve las de hoy y guarda las de otras veces (para «Anterior»)
async function cargarSeries() {
  const lista = [...new Set(ses.ejercicios.map(e => e.nombre))];
  if (!lista.length) { historial = []; return []; }
  const filas = await leer('series', {
    filtro: q => q.in('ejercicio', lista).order('hecha', { ascending: false }).limit(900),
    cache: 'series:' + ses.rutina,
  });
  historial = filas.filter(s => s.entreno !== ses.id);
  return filas.filter(s => s.entreno === ses.id);
}

// La última vez que se hizo un ejercicio: sus series en orden y la fecha
function ultimaVez(nombre) {
  const mias = historial.filter(s => s.ejercicio === nombre);
  if (!mias.length) return { series: [], fecha: null };
  const ult = mias.reduce((a, b) => a.hecha > b.hecha ? a : b).entreno;
  const series = mias.filter(s => s.entreno === ult).sort((a, b) => a.n - b.n);
  return { series, fecha: entrenos.find(e => e.id === ult)?.fecha ?? series[0].hecha.slice(0, 10) };
}
const planDe = nombre => rutinas.find(r => r.id === ses?.rutina)?.ejercicios.find(e => e.nombre === nombre) ?? null;

// Descanso de un ejercicio: el de la rutina («90 s», «2 min»), si no el del ejercicio, si no 2 minutos
function segundosDescanso(nombre) {
  const t = String(planDe(nombre)?.descanso || '').replace(',', '.');
  const m = t.match(/([\d.]+)\s*(min|m|')?/);
  if (m) return Math.round(Number(m[1]) * (m[2] ? 60 : 1));
  return Number(ejercicios.get(nombre)?.descanso_seg) || 120;
}

// Fila nueva: el tipo de la misma serie de la última vez (calentamiento o normal), sin números (sale la sugerencia en gris)
const filaVacia = (nombre, j) => ({ tipo: ultimaVez(nombre).series[j]?.tipo === 'calentamiento' ? 'calentamiento' : 'normal', kg: '', reps: '', id: null });
function nuevoEjercicio(nombre, nPlan) {
  const n = Math.max(ultimaVez(nombre).series.length, Number(nPlan) || 0, 1);
  return { nombre, filas: Array.from({ length: n }, (_, j) => filaVacia(nombre, j)) };
}

// Lo que se ve en gris en kg y reps: la misma serie de la última vez; si no hay, la fila de encima
function sugerencia(i, j) {
  const e = ses.ejercicios[i], a = ultimaVez(e.nombre).series[j];
  if (a) return { kg: a.kg == null ? '' : kgCorto(a.kg), reps: a.reps ?? '' };
  const arriba = e.filas[j - 1];
  return arriba ? { kg: arriba.kg, reps: arriba.reps } : { kg: '', reps: '' };
}

const marcadas = () => ses.ejercicios.flatMap(e => e.filas.filter(f => f.id).map(f => ({ ...f, ejercicio: e.nombre, kg: f.kg === '' ? null : kgN(f.kg), reps: f.reps === '' ? null : Number(f.reps) })));
const totales = () => {
  const t = marcadas().filter(deTrabajo);
  return { n: t.length, vol: Math.round(t.reduce((s, f) => s + Number(f.kg || 0) * Number(f.reps || 0), 0)) };
};

// ---------- Pintar ----------
function pintar() {
  if (vista === 'resumen' && resumen) raiz.innerHTML = pantallaResumen();
  else if (vista === 'entreno' && ses) raiz.innerHTML = pantallaEntreno();
  else raiz.innerHTML = pantallaElegir();
  recien = null;
  pintarDescanso();
}
// Repintar sin perder dónde estabas
function repintar() { const y = window.scrollY; pintar(); window.scrollTo(0, y); }

function pantallaElegir() {
  const ultima = r => entrenos.filter(e => e.rutina === r.id).reduce((a, e) => !a || e.fecha > a ? e.fecha : a, null);
  // Te toca: la que propone Hoy; si no, la que hace más tiempo que no haces
  const toca = sugerida && rutinas.some(r => r.id === sugerida) ? sugerida
    : [...rutinas].sort((a, b) => (ultima(a) ?? '') < (ultima(b) ?? '') ? -1 : 1)[0]?.id;
  const n = ses ? marcadas().length : 0;
  return `<div class="pagina gym">
    ${cabeceraGrande('Gimnasio', 'elige el día')}
    ${ses ? `<button type="button" class="gym-rut en-curso" data-acc="seguir">
      <span class="gym-rut-n">●</span>
      <span><span class="gym-rut-t">Seguir con ${esc(ses.nombre)}</span>
      <span class="etiqueta">${n} ${n === 1 ? 'serie' : 'series'} · empezaste hace ${duracion(Date.now() - new Date(ses.inicio))}</span></span>
      <span class="fl">${FL}</span></button>` : ''}
    ${rutinas.length ? `<div class="gym-ruts">${rutinas.map((r, i) => {
      const u = ultima(r), es = r.id === toca && !ses;
      return `<button type="button" class="gym-rut${es ? ' toca' : ''}" data-acc="empezar" data-id="${esc(r.id)}">
        <span class="gym-rut-n">${n2(i)}</span>
        <span><span class="gym-rut-t">${esc(r.nombre)}</span>
        <span class="etiqueta">${es ? '<span class="cereza">● Te toca</span> · ' : ''}${r.ejercicios.length} ${r.ejercicios.length === 1 ? 'ejercicio' : 'ejercicios'}${u ? ` · ${fechaCorta(u)} (${hace(u)})` : ''}</span></span>
        <span class="fl">${FL}</span></button>`;
    }).join('')}</div>` : '<section class="tarjeta"><p class="vacio">Aún no hay rutinas. Créalas en Plan › Entreno o pídele a Claude que las pase a Supabase.</p></section>'}
    <div class="acciones"><button type="button" class="enlace" data-acc="salir">Volver a Hoy</button></div>
  </div>`;
}

function pantallaEntreno() {
  const { n, vol } = totales();
  return `<div class="gym gym-entreno">
    <header class="gym-barra">
      <button type="button" class="enlace" data-acc="salir-entreno">Salir</button>
      <span class="gym-cifra"><b id="gym-tiempo">${hms(Date.now() - Date.parse(ses.inicio))}</b><small>duración</small></span>
      <span class="gym-cifra"><b>${num(vol)}</b><small>kg</small></span>
      <span class="gym-cifra"><b>${n}</b><small>${n === 1 ? 'serie' : 'series'}</small></span>
      <button type="button" class="boton principal-b peq" data-acc="terminar">Terminar</button>
    </header>
    <div class="gym-cab"><h1 class="gym-titulo">${esc(ses.nombre)}</h1><p class="etiqueta">/ En curso · ${ses.ejercicios.length} ${ses.ejercicios.length === 1 ? 'ejercicio' : 'ejercicios'}</p></div>
    ${ses.ejercicios.length ? ses.ejercicios.map(tarjetaEjercicio).join('') : '<p class="vacio">Sin ejercicios: añade el primero.</p>'}
    <div class="acciones gym-final"><button type="button" class="boton principal-b" data-acc="anadir-ej">Añadir ejercicio</button></div>
  </div>`;
}

function tarjetaEjercicio(e, i) {
  const ult = ultimaVez(e.nombre), plan = planDe(e.nombre);
  const hechas = e.filas.filter(f => f.id && deTrabajo(f)).length;
  const meta = [plan ? `${plan.series} × ${plan.reps || '—'}` : 'fuera de la rutina', `descanso ${reloj(segundosDescanso(e.nombre))}`,
    ult.fecha ? `última vez ${fechaCorta(ult.fecha)}` : 'primera vez'].join(' · ');
  let nNormal = 0;
  const filas = e.filas.map((f, j) => {
    const a = ult.series[j], s = sugerencia(i, j);
    const et = f.tipo === 'calentamiento' ? 'C' : f.tipo === 'fallo' ? 'F' : String(++nNormal);
    let sube = '';
    if (f.id && a && deTrabajo(f)) {
      const dk = kgN(f.kg) - Number(a.kg || 0), dr = Number(f.reps || 0) - Number(a.reps || 0);
      sube = dk > 0 ? `+${num(dk, 2)}` : dk === 0 && dr > 0 ? `+${dr} rep` : '';
    }
    return `<div class="gym-fila${f.id ? ' ok' : ''}${f.id && recien === `${i}-${j}` ? ' recien' : ''}">
      <button type="button" class="gym-sn ${f.tipo}" data-acc="fila" data-i="${i}" data-j="${j}" aria-label="Serie ${et}: cambiar tipo o quitar">${et}</button>
      <span class="gym-ant">${a ? serieTxt(a) : '—'}${sube ? `<em>${sube}</em>` : ''}</span>
      <input inputmode="decimal" enterkeyhint="next" autocomplete="off" data-i="${i}" data-j="${j}" data-c="kg" value="${esc(f.kg)}" placeholder="${esc(s.kg)}" aria-label="Kilos, serie ${et}">
      <input inputmode="numeric" enterkeyhint="done" autocomplete="off" data-i="${i}" data-j="${j}" data-c="reps" value="${esc(f.reps)}" placeholder="${esc(s.reps)}" aria-label="Repeticiones, serie ${et}">
      <button type="button" class="gym-ck" data-acc="ok" data-i="${i}" data-j="${j}" aria-pressed="${Boolean(f.id)}" aria-label="Serie ${et} hecha">✓</button>
    </div>`;
  }).join('');
  return `<section class="gym-ej${plan && hechas >= plan.series ? ' completo' : ''}" data-ej="${i}">
    <div class="gym-ej-cab"><span class="gym-ej-n">${n2(i)}</span><h2 class="gym-ej-t">${esc(e.nombre)}</h2>
      <button type="button" class="gym-x" data-acc="quitar-ej" data-i="${i}" aria-label="Quitar ${esc(e.nombre)}">×</button></div>
    <p class="etiqueta gym-ej-meta">${esc(meta)}</p>
    <div class="gym-fila gym-th" aria-hidden="true"><span>Serie</span><span>Anterior</span><span>kg</span><span>Reps</span><span>✓</span></div>
    ${filas}
    <button type="button" class="gym-mas" data-acc="mas-serie" data-i="${i}"><span class="cereza">+</span> Añadir serie</button>
  </section>`;
}

function pantallaResumen() {
  const { nombre, ms, filas, series, volumen, volAntes, volComparable } = resumen;
  // % de kilos movidos frente a la última vez, solo con los ejercicios que ya habías hecho
  const pct = volAntes ? Math.round(100 * (volComparable - volAntes) / volAntes) : null;
  return `<div class="pagina gym">
    ${cabeceraGrande('Hecho', `${esc(nombre)} · ${duracion(ms)}`)}
    <div class="gym-res-cifras">
      <div><b>${series}</b><span class="etiqueta">series</span></div>
      <div><b>${num(volumen)}</b><span class="etiqueta">kg movidos</span></div>
      <div><b class="${pct > 0 ? 'cereza' : ''}">${pct == null ? '—' : (pct > 0 ? '+' : pct < 0 ? '−' : '') + Math.abs(pct) + '\u00a0%'}</b><span class="etiqueta">frente a la última vez</span></div>
    </div>
    <section class="tarjeta ap">
      <div class="tarjeta-cab"><h2>Frente a la última vez</h2></div>
      <ol class="gym-resumen">${filas.map((f, i) => `<li>
        <span class="gym-ej-n">${n2(i)}</span>
        <span class="gym-r-ej">${esc(f.nombre)}${f.record ? ' <span class="cereza">· mejor marca</span>' : ''}<small>${esc(f.hoy)}</small></span>
        <span class="gym-cambio${f.sube ? ' sube' : ''}">${esc(f.cambio)}</span>
      </li>`).join('')}</ol>
      <p class="etiqueta">Se compara tu mejor serie de cada ejercicio (más peso; con el mismo peso, más repeticiones).</p>
    </section>
    <div class="acciones"><button type="button" class="boton principal-b" data-acc="salir">Volver a Hoy</button>
      <button type="button" class="boton" data-acc="otra">Ver los días</button></div>
  </div>`;
}

// ---------- Descanso: barra fina abajo ----------
function pintarDescanso() {
  let barra = document.getElementById('gym-descanso');
  if (!barra) {
    barra = document.createElement('div');
    barra.id = 'gym-descanso'; barra.className = 'gym-desc'; barra.setAttribute('role', 'timer'); barra.hidden = true;
    barra.innerHTML = `<i class="gym-desc-prog"></i><span class="etiqueta">Descanso</span><b id="gym-cuenta">0:00</b>
      <button type="button" data-acc="descanso" data-d="-15">−15</button><button type="button" data-acc="descanso" data-d="15">+15</button>
      <button type="button" data-acc="descanso" data-d="0">Saltar</button>`;
    barra.addEventListener('click', alHacerClic);
    document.body.appendChild(barra);
  }
  const visible = Boolean(descanso) && vista === 'entreno' && Boolean(ses) && !raiz.hidden;
  barra.hidden = !visible;
  document.body.classList.toggle('con-descanso', visible);
  if (!visible) return;
  const s = (descanso.fin - Date.now()) / 1000;
  barra.querySelector('#gym-cuenta').textContent = s > 0 ? reloj(s) : '¡Vamos!';
  barra.querySelector('.gym-desc-prog').style.setProperty('--p', Math.max(0, Math.min(1, s / descanso.total)).toFixed(3));
  barra.classList.toggle('acabado', s <= 0);
}

function tic() {
  if (!raiz) return;
  if (raiz.hidden) { const b = document.getElementById('gym-descanso'); if (b && !b.hidden) pintarDescanso(); return; }
  if (vista !== 'entreno' || !ses) return;
  const t = raiz.querySelector('#gym-tiempo');
  if (t) t.textContent = hms(Date.now() - Date.parse(ses.inicio));
  if (!descanso) return;
  const s = (descanso.fin - Date.now()) / 1000;
  if (s <= 0 && !descanso.avisado) {
    descanso.avisado = true;
    escribirLocal(CLAVE_DESCANSO, descanso);
    navigator.vibrate?.([300, 120, 300]);
    pitido();
  }
  if (s < -20) { descanso = null; escribirLocal(CLAVE_DESCANSO, null); }
  pintarDescanso();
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
  const inicio = new Date().toISOString();
  ses = { id: 'app-' + Date.now().toString(36), rutina: r.id, nombre: r.nombre, inicio, ejercicios: r.ejercicios.map(e => ({ nombre: e.nombre, filas: [] })) };
  guardar('entrenos', { id: ses.id, fecha: hoyISO(), rutina: r.id, inicio, fuente: 'app' });
  window.dispatchEvent(new CustomEvent('entreno-empezado'));   // el calendario del gimnasio lo marca a medias
  activarAudio();
  await cargarSeries();
  ses.ejercicios = r.ejercicios.map(e => nuevoEjercicio(e.nombre, e.series));
  guardarSes();
  vista = 'entreno';
  mantenerPantalla(true);
  pintar();
  window.scrollTo(0, 0);
  if (!ses.ejercicios.length) anadirEjercicio();
}

const filaASerie = (i, j) => {
  const e = ses.ejercicios[i], f = e.filas[j];
  return { id: f.id, entreno: ses.id, ejercicio: e.nombre, orden: i, n: j, tipo: f.tipo, kg: f.kg === '' || kgN(f.kg) === 0 ? null : kgN(f.kg), reps: f.reps === '' ? null : Number(f.reps), hecha: f.hecha };
};

// ✓: guarda la serie al momento (o la borra si ya estaba marcada) y empieza el descanso
function marcar(i, j) {
  activarAudio();
  const e = ses.ejercicios[i], f = e?.filas[j];
  if (!f) return;
  if (f.id) {
    borrar('series', { id: f.id });
    f.id = null; f.hecha = null;
    guardarSes(); repintar();
    return;
  }
  const s = sugerencia(i, j);
  if (f.kg === '' && s.kg !== '' && s.kg !== '—') f.kg = String(s.kg);
  if (f.reps === '' && s.reps !== '') f.reps = String(s.reps);
  if (f.reps === '' || !Number.isFinite(Number(f.reps))) {   // sin repeticiones no se puede marcar
    raiz.querySelector(`input[data-i="${i}"][data-j="${j}"][data-c="reps"]`)?.focus();
    return;
  }
  f.id = `${ses.id}-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 4)}`;
  f.hecha = new Date().toISOString();
  guardar('series', filaASerie(i, j));   // al momento (sin conexión, se queda en la cola y se envía después)
  const seg = f.tipo === 'calentamiento' ? Math.min(60, segundosDescanso(e.nombre)) : segundosDescanso(e.nombre);
  descanso = { fin: Date.now() + seg * 1000, total: seg, avisado: false };
  escribirLocal(CLAVE_DESCANSO, descanso);
  navigator.vibrate?.(20);
  recien = `${i}-${j}`;
  guardarSes(); repintar();
}

function alEscribir(e) {
  const el = e.target, c = el.dataset?.c;
  if (!c || !ses) return;
  const f = ses.ejercicios[el.dataset.i]?.filas[el.dataset.j];
  if (!f) return;
  f[c] = el.value.trim();
  guardarSes();
}
// Al salir de una casilla de una serie ya marcada, se vuelve a guardar con el valor nuevo
function alCambiar(e) {
  const el = e.target, c = el.dataset?.c;
  if (!c || !ses) return;
  const i = Number(el.dataset.i), j = Number(el.dataset.j), f = ses.ejercicios[i]?.filas[j];
  if (f?.id) { guardar('series', filaASerie(i, j)); repintar(); }
}

// Tocar el número de una serie: tipo (normal, calentamiento, al fallo) o quitarla
async function opcionesFila(i, j) {
  const f = ses.ejercicios[i].filas[j];
  const v = await elegir({
    titulo: `Serie ${j + 1} · ${ses.ejercicios[i].nombre}`,
    opciones: [
      { valor: 'normal', texto: 'Normal', clase: f.tipo === 'normal' ? 'main' : '' },
      { valor: 'calentamiento', texto: 'Calentamiento', detalle: 'No cuenta para el volumen ni la comparación', clase: f.tipo === 'calentamiento' ? 'main' : '' },
      { valor: 'fallo', texto: 'Al fallo', clase: f.tipo === 'fallo' ? 'main' : '' },
      { valor: 'quitar', texto: 'Quitar esta serie', detalle: f.id ? 'Se borra también en Supabase' : '', clase: 'peligro' },
    ],
  });
  if (!v) return;
  if (v === 'quitar') {
    if (f.id) borrar('series', { id: f.id });
    ses.ejercicios[i].filas.splice(j, 1);
  } else {
    f.tipo = v;
    if (f.id) guardar('series', filaASerie(i, j));
  }
  guardarSes(); repintar();
}

async function quitarEjercicio(i) {
  const e = ses.ejercicios[i], hechas = e.filas.filter(f => f.id);
  if (!confirm(`¿Quitar ${e.nombre} de este entreno?${hechas.length ? ` Se borrarán sus ${hechas.length} ${hechas.length === 1 ? 'serie' : 'series'} marcadas, también en Supabase.` : ''}`)) return;
  for (const f of hechas) borrar('series', { id: f.id });
  ses.ejercicios.splice(i, 1);
  guardarSes(); repintar();
}

// Buscador de ejercicios: los que ya has hecho, o uno nuevo con el nombre que escribas
function buscarEjercicio() {
  const dlg = document.getElementById('dlg');
  const ya = new Set(ses.ejercicios.map(e => e.nombre));
  const todos = [...new Set([...ejercicios.keys(), ...rutinas.flatMap(r => r.ejercicios.map(e => e.nombre))])].filter(n => !ya.has(n)).sort((a, b) => a.localeCompare(b, 'es'));
  const deRutina = n => rutinas.find(r => r.ejercicios.some(e => e.nombre === n))?.nombre ?? '';
  dlg.innerHTML = `<form class="form gym-buscar" method="dialog">
    <h2>Añadir ejercicio</h2>
    <input type="search" id="gym-q" placeholder="Buscar o escribir uno nuevo" autocomplete="off" enterkeyhint="search">
    <ul class="gym-buscar-lista" id="gym-res"></ul>
    <div class="form-botones"><span class="hueco"></span><button type="submit" class="btn" value="">Cancelar</button></div></form>`;
  const q = dlg.querySelector('#gym-q'), res = dlg.querySelector('#gym-res');
  const pintarLista = () => {
    const t = sinTildes(q.value), escrito = q.value.trim();
    const encontrados = todos.filter(n => sinTildes(n).includes(t)).slice(0, 80);
    const nuevo = escrito && !todos.some(n => sinTildes(n) === t) && !ya.has(escrito);
    res.innerHTML = encontrados.map(n => `<li><button type="submit" value="${esc(n)}">${esc(n)}<small>${esc(deRutina(n))}</small></button></li>`).join('')
      + (nuevo ? `<li><button type="submit" value="${esc(escrito)}">${esc(escrito)}<small class="cereza">nuevo</small></button></li>` : '')
      || '<li class="vacio">No hay ninguno con ese nombre.</li>';
  };
  q.addEventListener('input', pintarLista);
  q.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); res.querySelector('button')?.click(); } });
  pintarLista();
  return new Promise(ok => {
    dlg.addEventListener('close', () => ok(dlg.returnValue || null), { once: true });
    dlg.returnValue = '';
    dlg.showModal();
    q.focus();
  });
}

async function anadirEjercicio() {
  const nombre = await buscarEjercicio();
  if (!nombre || !ses) return;
  if (!ejercicios.has(nombre)) {
    const fila = { id: sinTildes(nombre).replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'ej-' + Date.now().toString(36), nombre, paso_kg: 2.5, descanso_seg: 120 };
    ejercicios.set(nombre, fila);
    guardar('ejercicios', fila);
  }
  ses.ejercicios.push({ nombre, filas: [] });
  const hechas = await cargarSeries();
  const e = ses.ejercicios.at(-1);
  Object.assign(e, nuevoEjercicio(nombre, 3));
  for (const s of hechas.filter(x => x.ejercicio === nombre)) e.filas.unshift({ tipo: s.tipo, kg: String(s.kg ?? ''), reps: String(s.reps ?? ''), id: s.id, hecha: s.hecha });
  guardarSes();
  pintar();
  raiz.querySelector(`[data-ej="${ses.ejercicios.length - 1}"]`)?.scrollIntoView({ block: 'start', behavior: 'smooth' });
}

// «Salir» en pleno entreno: dejarlo a medias, terminarlo o tirarlo
async function salirDelEntreno() {
  const n = marcadas().length;
  const v = await elegir({
    titulo: `Salir de ${ses.nombre}`,
    texto: `Llevas ${n} ${n === 1 ? 'serie marcada' : 'series marcadas'} y ${duracion(Date.now() - new Date(ses.inicio))}.`,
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
  const n = marcadas().length;
  if (preguntar && !confirm(`¿Descartar ${ses.nombre}?${n ? ` Se borrarán sus ${n} ${n === 1 ? 'serie' : 'series'}, también en Supabase.` : ''} No se puede deshacer.`)) return;
  const id = ses.id;
  quitarDeCola(x => (x.tabla === 'series' && x.fila.entreno === id) || (x.tabla === 'entrenos' && x.fila.id === id && x.op !== 'borrar'));
  borrar('entrenos', { id });
  window.dispatchEvent(new CustomEvent('entreno-terminado'));   // el calendario del gimnasio se recarga
  historial = historial.filter(s => s.entreno !== id);
  cerrarSesion();
  vista = 'elegir';
  pintar();
}

function terminar(yaElegido = false) {
  const hechas = marcadas(), nTrabajo = hechas.filter(deTrabajo).length;
  if (!hechas.length) {
    if (!confirm('No has marcado ninguna serie. ¿Descartar este entreno?')) return;
    descartar(false);
    return;
  }
  if (!yaElegido && !confirm(`¿Terminar ${ses.nombre}? Llevas ${nTrabajo} ${nTrabajo === 1 ? 'serie' : 'series'}.`)) return;
  const fin = new Date().toISOString();
  actualizar('entrenos', { id: ses.id, fin });
  window.dispatchEvent(new CustomEvent('entreno-terminado'));
  resumen = calcularResumen(hechas, Date.parse(fin) - Date.parse(ses.inicio));
  cerrarSesion();
  vista = 'resumen';
  pintar();
  window.scrollTo(0, 0);
}

function cerrarSesion() {
  ses = null; descanso = null;
  escribirLocal(CLAVE_SESION, null); escribirLocal(CLAVE_DESCANSO, null);
  mantenerPantalla(false);
  pintarDescanso();
}

// Lo de hoy frente a la última vez, ejercicio a ejercicio
function calcularResumen(hechas, ms) {
  const mejor = ss => ss.filter(deTrabajo).sort((a, b) => Number(b.kg ?? 0) - Number(a.kg ?? 0) || (b.reps ?? 0) - (a.reps ?? 0))[0];
  const vol = ss => ss.filter(deTrabajo).reduce((t, s) => t + Number(s.kg ?? 0) * Number(s.reps ?? 0), 0);
  const nombres = [...new Set(hechas.map(s => s.ejercicio))];
  let volAntes = 0, comparable = 0;
  const filas = nombres.map(nombre => {
    const hoy = hechas.filter(s => s.ejercicio === nombre), ult = ultimaVez(nombre).series, a = mejor(hoy), b = mejor(ult);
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
  return { nombre: ses.nombre, ms, filas, series: hechas.filter(deTrabajo).length, volumen: Math.round(vol(hechas)), volAntes, volComparable: comparable };
}

function alHacerClic(e) {
  const el = e.target.closest('button[data-acc]');
  if (!el) return;
  const { acc, id } = el.dataset, i = Number(el.dataset.i), j = Number(el.dataset.j);
  switch (acc) {
    case 'empezar': empezar(id); break;
    case 'seguir': vista = 'entreno'; mantenerPantalla(true); pintar(); break;
    case 'salir': window.dispatchEvent(new CustomEvent('ir-pestana', { detail: 'hoy' })); break;
    case 'otra': resumen = null; vista = 'elegir'; pintar(); break;
    case 'ok': marcar(i, j); break;
    case 'fila': opcionesFila(i, j); break;
    case 'mas-serie': {
      const filas = ses.ejercicios[i].filas, arriba = filas.at(-1);
      filas.push({ tipo: 'normal', kg: arriba?.kg ?? '', reps: arriba?.reps ?? '', id: null });
      guardarSes(); repintar();
      break;
    }
    case 'quitar-ej': quitarEjercicio(i); break;
    case 'anadir-ej': anadirEjercicio(); break;
    case 'terminar': terminar(); break;
    case 'salir-entreno': salirDelEntreno(); break;
    case 'descanso': {
      const d = Number(el.dataset.d);
      if (!descanso) break;
      if (d === 0) descanso = null;
      else { descanso.fin = Math.max(Date.now(), descanso.fin + d * 1000); descanso.total = Math.max(descanso.total, (descanso.fin - Date.now()) / 1000); descanso.avisado = false; }
      escribirLocal(CLAVE_DESCANSO, descanso);
      pintarDescanso();
      break;
    }
  }
}
