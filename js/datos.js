// Única capa que habla con Supabase. El resto de la app solo usa: leer, guardar, borrar.
// Cada cambio va primero a una «cola» en el móvil (localStorage) y luego se envía;
// si no hay conexión, se reintenta al volver. Así no se pierde ningún tick.
import { createClient } from 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.120.0/+esm';
import { SUPABASE_URL, SUPABASE_CLAVE } from './config.js';

export const configurado = Boolean(SUPABASE_URL && SUPABASE_CLAVE);
const sb = configurado ? createClient(SUPABASE_URL, SUPABASE_CLAVE) : null;

// Columnas que identifican una fila en cada tabla (además de user_id)
const CLAVES = {
  plantillas: ['dia_semana'], dias: ['fecha'], semanas: ['lunes'], habitos: ['id'], habitos_dia: ['fecha'],
  objetivos: ['id'], pesos: ['fecha'], plan_secciones: ['id'], llamadas: ['id'], eventos: ['id'], rezos: ['fecha'], ajustes: [],
  rutinas: ['id'], entrenos: ['id'], salud: ['fecha'], ejercicios: ['id'], series: ['id'], agua: ['fecha'],
};

let uid = null;

// ---------- Sesión ----------
export async function sesion() {
  const { data } = await sb.auth.getSession(); // funciona sin conexión: lee la sesión guardada
  uid = data.session?.user?.id ?? null;
  return data.session;
}

export async function iniciarSesion(correo, contrasena) {
  const { data, error } = await sb.auth.signInWithPassword({ email: correo, password: contrasena });
  if (error) throw error;
  uid = data.user.id;
  return data.user;
}

export async function cerrarSesion() {
  if (hayPendientes() && !confirm('Hay cambios sin enviar todavía. Si cierras sesión se perderán. ¿Cerrar igualmente?')) return false;
  const prefijo = `app:${uid}:`;
  Object.keys(localStorage).filter(k => k.startsWith(prefijo)).forEach(k => localStorage.removeItem(k));
  await sb.auth.signOut();
  uid = null;
  return true;
}

export const alCerrarSesion = fn => sb?.auth.onAuthStateChange(ev => { if (ev === 'SIGNED_OUT') fn(); });

// ---------- Copia local ----------
const clave = k => `app:${uid}:${k}`;
function leerLocal(k, porDefecto) {
  try { const v = localStorage.getItem(clave(k)); return v ? JSON.parse(v) : porDefecto; } catch { return porDefecto; }
}
function escribirLocal(k, v) {
  try { localStorage.setItem(clave(k), JSON.stringify(v)); } catch { /* móvil sin espacio: seguimos */ }
}

// ---------- Estado (para el aviso de arriba) ----------
let estado = 'ok';
const oyentes = new Set();
export function alCambiarEstado(fn) { oyentes.add(fn); fn(estado); }
function ponerEstado(e) { estado = e; oyentes.forEach(fn => fn(e)); }

// ---------- Leer ----------
const idFila = (tabla, fila) => tabla + '|' + CLAVES[tabla].map(c => fila[c]).join('|');

// Mezcla con lo leído los cambios que aún están en la cola, para no «deshacer» lo que acabas de tocar
function conCola(tabla, filas) {
  const res = filas.map(f => ({ ...f }));
  for (const x of cola().filter(x => x.tabla === tabla)) {
    if (x.op === 'hecho') {   // un solo tick pendiente: se aplica sobre el día que venga
      const d = res.find(f => f.fecha === x.fila.fecha);
      if (d) { d.hechos = { ...(d.hechos || {}) }; if (x.fila.valor == null) delete d.hechos[x.fila.id]; else d.hechos[x.fila.id] = x.fila.valor; }
      continue;
    }
    if (x.op === 'agua') {   // un vaso pendiente: se suma a lo que venga de ese día
      const d = res.find(f => f.fecha === x.fila.fecha);
      if (d) d.ml = Math.max(0, Number(d.ml || 0) + x.fila.ml); else res.push({ fecha: x.fila.fecha, ml: Math.max(0, x.fila.ml) });
      continue;
    }
    const i = res.findIndex(f => idFila(tabla, f) === x.k);
    if (x.op === 'crear') { if (i < 0) res.push({ ...x.fila }); continue; }   // crear no pisa lo que ya hay
    if (x.op === 'actualizar') { if (i >= 0) Object.assign(res[i], x.fila); continue; }   // solo si la fila existe
    if (x.op === 'borrar') { if (i >= 0) res.splice(i, 1); }
    else if (i >= 0) Object.assign(res[i], x.fila);
    else res.push({ ...x.fila });
  }
  return res;
}

// leer('dias', { filtro: q => q.eq('fecha', '2026-12-13'), orden: 'orden', cache: 'dia:2026-12-13' })
// Devuelve un array de filas; filas.servidor = true si vienen de Supabase (no de la copia local).
export async function leer(tabla, { filtro, orden, cache } = {}) {
  const k = 't:' + (cache || tabla);
  try {
    let q = sb.from(tabla).select('*');
    if (filtro) q = filtro(q);
    if (orden) q = q.order(orden);
    const { data, error } = await q;
    if (error) throw error;
    escribirLocal(k, data);
    const filas = conCola(tabla, data);
    filas.servidor = true;
    return filas;
  } catch (e) {
    console.warn('Leyendo de la copia local:', tabla, e.message);
    if (!navigator.onLine) ponerEstado('sin_conexion');
    const filas = conCola(tabla, leerLocal(k, []));
    filas.servidor = false;
    return filas;
  }
}

// ---------- Guardar ----------
const cola = () => leerLocal('cola', []);
export const hayPendientes = () => uid !== null && cola().length > 0;

// guardar('dias', { fecha: '2026-12-13', hechos: {...} }): solo cambia las columnas que pasas
export function guardar(tabla, fila) {
  const c = cola();
  const k = idFila(tabla, fila);
  const i = c.findIndex(x => x.k === k);
  if (i >= 0 && (c[i].op === 'guardar' || c[i].op === 'crear')) c[i].fila = { ...c[i].fila, ...fila };
  else { if (i >= 0) c.splice(i, 1); c.push({ k, tabla, op: 'guardar', fila: { ...fila } }); }
  escribirLocal('cola', c);
  programarEnvio();
}

// actualizar('eventos', { id: 'ev1', hecho: true }): cambia SOLO esas columnas de una fila que ya existe
// (no reescribe el resto, por si Claude ha cambiado otra cosa de esa fila)
export function actualizar(tabla, fila) {
  const c = cola(), k = idFila(tabla, fila);
  const i = c.findIndex(x => x.k === k && x.op === 'actualizar');
  if (i >= 0) c[i].fila = { ...c[i].fila, ...fila };
  else c.push({ k, tabla, op: 'actualizar', fila: { ...fila } });
  escribirLocal('cola', c);
  programarEnvio();
}

// crear('dias', {...}): crea la fila solo si no existe en Supabase; si ya existe (la ha escrito Claude), no la toca
export function crear(tabla, fila) {
  const c = cola(), k = idFila(tabla, fila);
  if (c.some(x => x.k === k)) return;
  c.push({ k, tabla, op: 'crear', fila: { ...fila } });
  escribirLocal('cola', c);
  programarEnvio();
}

// Tacha o destacha UNA cosa del día sin mandar el día entero: en Supabase solo cambia esa clave de «hechos».
// valor: true (hecho), "saltado" (no lo voy a hacer) o null (quitar)
export function marcarHecho(fecha, id, valor) {
  const c = cola(), k = `hecho|${fecha}|${id}`;
  const i = c.findIndex(x => x.k === k);
  if (i >= 0) c.splice(i, 1);
  c.push({ k, tabla: 'dias', op: 'hecho', fila: { fecha, id, valor } });
  escribirLocal('cola', c);
  programarEnvio();
}

// Suma (o resta) agua al día. Cada vaso es una operación aparte en la cola (no se juntan) y en Supabase
// se suma sobre lo que haya, así dos dispositivos no se pisan. meta: ml para tachar la casilla ese día.
export function sumarAgua(fecha, ml, meta) {
  const c = cola();
  c.push({ k: `agua|${fecha}|${Date.now()}|${Math.random().toString(36).slice(2, 6)}`, tabla: 'agua', op: 'agua', fila: { fecha, ml, meta } });
  escribirLocal('cola', c);
  programarEnvio(150);
}

// Quita de la cola lo pendiente que cumpla la condición (p. ej. las series de un entreno que se descarta)
export function quitarDeCola(cumple) {
  escribirLocal('cola', cola().filter(x => !cumple(x)));
}

export function borrar(tabla, fila) {
  const c = cola().filter(x => x.k !== idFila(tabla, fila));
  c.push({ k: idFila(tabla, fila), tabla, op: 'borrar', fila: { ...fila } });
  escribirLocal('cola', c);
  programarEnvio();
}

let temporizador = null;
function programarEnvio(ms = 400) {
  ponerEstado(navigator.onLine ? 'guardando' : 'sin_conexion');
  clearTimeout(temporizador);
  temporizador = setTimeout(enviarCola, ms);
}

// Llama a una función de Supabase (Edge Function) con la sesión actual. Devuelve su JSON, también si es un error.
// Antes envía lo pendiente, para que la función vea el día tal como está en el móvil.
export async function llamarFuncion(nombre, cuerpo) {
  if (!sb) return { error: 'sin_config', mensaje: 'Falta configurar Supabase.' };
  if (!navigator.onLine) return { error: 'sin_red', mensaje: 'Sin conexión: esto necesita internet.' };
  for (let i = 0; i < 3 && cola().length; i++) { await enviarCola(); if (cola().length) await new Promise(r => setTimeout(r, 800)); }
  const { data, error } = await sb.functions.invoke(nombre, { body: cuerpo });
  if (!error) return data;
  try { return await error.context.json(); } catch { return { error: 'red', mensaje: 'No se ha podido llamar a la función. Prueba otra vez.' }; }
}

let enviando = false;
export async function enviarCola() {
  if (enviando || !uid) return;
  if (!navigator.onLine) { if (cola().length) ponerEstado('sin_conexion'); return; }
  enviando = true;
  try {
    let c = cola();
    while (c.length) {
      const x = c[0];
      let r;
      if (x.op === 'guardar' || x.op === 'crear') {
        r = await sb.from(x.tabla).upsert({ ...x.fila, user_id: uid },
          { onConflict: ['user_id', ...CLAVES[x.tabla]].join(','), ignoreDuplicates: x.op === 'crear' });
      } else if (x.op === 'actualizar') {
        const cambios = { ...x.fila };
        CLAVES[x.tabla].forEach(col => delete cambios[col]);
        let q = sb.from(x.tabla).update(cambios).eq('user_id', uid);
        for (const col of CLAVES[x.tabla]) q = q.eq(col, x.fila[col]);
        r = await q;
      } else if (x.op === 'agua') {
        r = await sb.rpc('sumar_agua', { p_fecha: x.fila.fecha, p_ml: x.fila.ml, p_meta: x.fila.meta ?? null });
      } else if (x.op === 'hecho') {
        r = await sb.rpc('poner_hecho', { p_fecha: x.fila.fecha, p_id: x.fila.id, p_valor: x.fila.valor });
      } else {
        let q = sb.from(x.tabla).delete().eq('user_id', uid);
        for (const col of CLAVES[x.tabla]) q = q.eq(col, x.fila[col]);
        r = await q;
      }
      // Una serie de un entreno que ya no existe (se descartó, quizá en otro dispositivo): no hay nada que guardar
      const huerfana = r.error?.code === '23503' && x.tabla === 'series';
      if (huerfana) { console.info('Descartado: su entreno ya no existe', x); r = { error: null }; }
      const errorDefinitivo = r.error && r.status >= 400 && r.status < 500 && r.status !== 401;
      if (r.error && !errorDefinitivo) throw r.error; // red o sesión: se reintenta más tarde
      if (errorDefinitivo) { console.error('Cambio rechazado por Supabase:', x, r.error); ponerEstado('error'); }
      // Quita de la cola lo enviado, salvo que haya cambiado mientras se enviaba
      c = cola();
      if (c.length && c[0].k === x.k && JSON.stringify(c[0]) === JSON.stringify(x)) c.shift();
      escribirLocal('cola', c);
    }
    if (estado !== 'error') ponerEstado('ok');
  } catch (e) {
    console.warn('No se pudo enviar, se reintentará:', e.message);
    ponerEstado(navigator.onLine ? 'reintentando' : 'sin_conexion');
    setTimeout(enviarCola, 15000);
  } finally {
    enviando = false;
  }
}

window.addEventListener('online', () => enviarCola());
window.addEventListener('offline', () => { if (cola().length) ponerEstado('sin_conexion'); });
