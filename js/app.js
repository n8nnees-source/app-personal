// Arranque: sesión, pestañas y aviso de guardado.
import { configurado, sesion, iniciarSesion, cerrarSesion, alCerrarSesion, alCambiarEstado, enviarCola, leer } from './datos.js';
import * as hoy from './hoy.js';
import * as calendario from './calendario.js';
import * as semana from './semana.js';
import * as objetivos from './objetivos.js';
import * as plan from './plan.js';
import * as progreso from './progreso.js';
import * as gimnasio from './gimnasio.js';
import { entrada } from './movimiento.js';

// Cada pestaña y su módulo
const PESTANAS = {
  hoy: { mod: hoy },
  calendario: { mod: calendario },
  semana: { mod: semana },
  objetivos: { mod: objetivos },
  plan: { mod: plan },
  progreso: { mod: progreso },
  gimnasio: { mod: gimnasio },   // no tiene botón en las pestañas: se entra desde Hoy o Plan
};
const montadas = new Set();
const $ = sel => document.querySelector(sel);

function mostrarPantalla(id) {
  for (const p of document.querySelectorAll('.pantalla')) p.hidden = p.id !== id;
}

async function arrancar() {
  if (!configurado) { mostrarPantalla('sin-config'); return; }
  const s = await sesion();
  if (s) entrar(); else mostrarPantalla('login');
}

$('#form-login').addEventListener('submit', async e => {
  e.preventDefault();
  const err = $('#login-error'), boton = e.target.querySelector('button');
  err.hidden = true;
  boton.disabled = true;
  try {
    await iniciarSesion(e.target.correo.value.trim(), e.target.contrasena.value);
    entrar();
  } catch (ex) {
    err.hidden = false;
    err.textContent = !navigator.onLine ? 'Sin conexión: para entrar la primera vez necesitas internet.'
      : /invalid login/i.test(ex.message) ? 'Correo o contraseña incorrectos.'
      : 'No se ha podido entrar: ' + ex.message;
  } finally {
    boton.disabled = false;
  }
});

// Enlaces directos: ?vista=calendario abre esa pestaña; con &dia=AAAA-MM-DD, el Calendario abre ese día.
// Se leen una vez y se quitan de la dirección (luego manda el #pestaña de siempre).
function vistaDelEnlace() {
  const q = new URLSearchParams(location.search);
  const vista = q.get('vista'), dia = q.get('dia');
  if (!vista && !dia) return null;
  history.replaceState(null, '', location.pathname + location.hash);
  if (!PESTANAS[vista]) return null;
  const d = /^\d{4}-\d{2}-\d{2}$/.test(dia ?? '') ? new Date(dia + 'T12:00:00') : null;
  if (vista === 'calendario' && d && !isNaN(d) && d.toISOString().slice(0, 10) === dia) calendario.elegirDia(dia);
  return vista;
}

function entrar() {
  mostrarPantalla('app');
  irA(vistaDelEnlace() || location.hash.slice(1) || 'hoy');
  enviarCola();
  leer('ajustes').then(aj => { ciudad = aj[0]?.datos?.ciudad || ''; pintarFecha(); }).catch(() => {});
}

async function irA(nombre) {
  if (!PESTANAS[nombre]) nombre = 'hoy';
  for (const b of document.querySelectorAll('nav.pestanas button')) b.setAttribute('aria-current', b.dataset.p === nombre ? 'page' : 'false');
  for (const sec of document.querySelectorAll('main > section')) sec.hidden = sec.id !== 'p-' + nombre;
  if (location.hash !== '#' + nombre) history.replaceState(null, '', '#' + nombre);
  window.scrollTo(0, 0);
  document.body.classList.toggle('modo-gym', nombre === 'gimnasio');   // el gimnasio va a pantalla completa (sin pestañas abajo)
  const sec = document.getElementById('p-' + nombre), { mod } = PESTANAS[nombre];
  if (montadas.has(nombre)) { await mod.refrescar(); if (!sec.hidden) entrada(sec); return; }
  montadas.add(nombre);
  await mod.montar(sec);
}

// Desde Hoy o Plan: abrir el gimnasio (proponiendo una rutina) · desde el gimnasio: volver a otra pestaña
window.addEventListener('ir-gimnasio', e => { gimnasio.sugerir(e.detail); irA('gimnasio'); });
window.addEventListener('ir-pestana', e => irA(e.detail));

// Desde otra pestaña (Semana): abrir Hoy en un día concreto
window.addEventListener('ir-dia', async e => {
  await irA('hoy');
  await hoy.verDia(e.detail);
});

document.querySelector('nav.pestanas').addEventListener('click', e => {
  const b = e.target.closest('button[data-p]');
  if (b) irA(b.dataset.p);
});

document.addEventListener('click', async e => {
  if (e.target.id === 'salir' && await cerrarSesion()) location.reload();
});
alCerrarSesion?.(() => mostrarPantalla('login'));

// Al volver a la app (desde otra app o del bloqueo): envía lo pendiente y recarga la pestaña visible
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState !== 'visible' || $('#app').hidden) return;
  enviarCola();
  const activa = location.hash.slice(1) || 'hoy';
  PESTANAS[activa]?.mod?.refrescar();
});

// Cabecera tipo estudio: «+ Ciudad · 11:47:05 (GMT+1)», la hora en directo.
// La ciudad sale de ajustes.datos.ciudad (Supabase): ningún dato personal en el código.
let ciudad = '';
function pintarFecha() {
  const d = new Date(), hora = d.toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
  const h = -d.getTimezoneOffset() / 60, gmt = `GMT${h >= 0 ? '+' : '−'}${Math.abs(h)}`;
  $('#fecha-cab').textContent = `${ciudad ? '+ ' + ciudad + ' · ' : ''}${hora} (${gmt})`;
}
pintarFecha();
setInterval(pintarFecha, 1000);

// Aviso pequeño arriba: guardado / guardando / sin conexión
const TEXTOS = {
  ok: '', guardando: 'Guardando…', reintentando: 'No se ha podido guardar: reintentando…',
  sin_conexion: 'Sin conexión: se guardará al volver', error: 'Un cambio no se ha podido guardar. Recarga la app.',
};
alCambiarEstado(e => {
  const el = $('#estado');
  el.textContent = TEXTOS[e];
  el.hidden = !TEXTOS[e];
  el.className = 'estado ' + e;
});

// Service worker: guarda la app en el móvil para que abra sin conexión.
// Cuando hay versión nueva de sw.js, entra sola y la página se recarga una vez para usarla.
if ('serviceWorker' in navigator) {
  const habiaVersion = Boolean(navigator.serviceWorker.controller); // en la primera visita no hace falta recargar
  let recargando = false;
  const recargar = () => {
    if (recargando) return;
    const dlg = document.getElementById('dlg');
    if (dlg.open) { dlg.addEventListener('close', recargar, { once: true }); return; } // no cortar una edición
    recargando = true;
    location.reload();
  };
  navigator.serviceWorker.addEventListener('controllerchange', () => { if (habiaVersion) recargar(); });
  navigator.serviceWorker.register('./sw.js', { updateViaCache: 'none' }).then(reg => {
    // Al volver a la app, pregunta si hay versión nueva
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') reg.update().catch(() => {}); });
  }).catch(() => {});
}

arrancar();
