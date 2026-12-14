// Arranque: sesión, pestañas y aviso de guardado.
import { configurado, sesion, iniciarSesion, cerrarSesion, alCerrarSesion, alCambiarEstado, enviarCola } from './datos.js';
import * as hoy from './hoy.js';
import * as calendario from './calendario.js';
import { MESES_CORTOS } from './fechas.js';

// Cada pestaña: su módulo (o null si llega en una fase posterior)
const PESTANAS = {
  hoy: { mod: hoy },
  calendario: { mod: calendario },
  semana: { mod: null, fase: 2 },
  objetivos: { mod: null, fase: 3 },
  plan: { mod: null, fase: 2 },
  progreso: { mod: null, fase: 3 },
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

function entrar() {
  mostrarPantalla('app');
  irA(location.hash.slice(1) || 'hoy');
  enviarCola();
}

async function irA(nombre) {
  if (!PESTANAS[nombre]) nombre = 'hoy';
  for (const b of document.querySelectorAll('nav.pestanas button')) b.setAttribute('aria-current', b.dataset.p === nombre ? 'page' : 'false');
  for (const sec of document.querySelectorAll('main > section')) sec.hidden = sec.id !== 'p-' + nombre;
  if (location.hash !== '#' + nombre) history.replaceState(null, '', '#' + nombre);
  window.scrollTo(0, 0);
  const sec = document.getElementById('p-' + nombre), { mod, fase } = PESTANAS[nombre];
  if (montadas.has(nombre)) { mod?.refrescar(); return; }
  montadas.add(nombre);
  if (mod) await mod.montar(sec);
  else sec.innerHTML = `<h1 class="titulo-pestana">${sec.dataset.titulo}<span class="cereza">.</span></h1>
    <section class="tarjeta"><p class="vacio">Llega en la fase ${fase}.</p></section>
    ${nombre === 'progreso' ? '<section class="tarjeta"><div class="acciones"><button type="button" class="boton peq" id="salir">Cerrar sesión</button></div></section>' : ''}`;
}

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

// Fecha y hora de la cabecera: «Lun 14 dic · 11:47»
const DIAS_CORTOS = ['Dom', 'Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb'];
function pintarFecha() {
  const d = new Date(), hora = d.toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' });
  $('#fecha-cab').textContent = `${DIAS_CORTOS[d.getDay()]} ${d.getDate()} ${MESES_CORTOS[d.getMonth()]} · ${hora}`;
}
pintarFecha();
setInterval(pintarFecha, 10000);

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
