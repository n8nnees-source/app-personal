// Lo que comparten Hoy, Calendario y Semana: el plan de cualquier día (de la tabla dias o, si aún no existe,
// de su plantilla con las horas de rezo) y qué bloques son «lo importante». Ningún dato personal aquí.
import { leer } from './datos.js';
import { minutos, sumarDias, diaSemana } from './fechas.js';

const dos = n => String(n).padStart(2, '0');
export const aHora = m => `${dos(Math.floor(m / 60) % 24)}:${dos(m % 60)}`;
export const sinTildes = s => String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').trim();

// Al crear el día desde la plantilla, los bloques de rezo (tipo «rezo» y título Fajr, Dhuhr, Asr, Maghrib o Isha)
// cogen la hora de la tabla rezos de ese día. Si el bloque tiene «hasta», se mueve igual para conservar la duración.
const REZOS = ['fajr', 'dhuhr', 'asr', 'maghrib', 'isha'];
export function conHorasDeRezo(bloques, horas) {
  if (!horas) return bloques;
  return bloques.map(b => {
    const nombre = b.tipo === 'rezo' && REZOS.find(r => new RegExp(`\\b${r}\\b`, 'i').test(b.titulo || ''));
    const nueva = nombre && horas[nombre] ? String(horas[nombre]).slice(0, 5) : null;
    if (!nueva) return b;
    const hasta = b.hasta ? aHora(minutos(nueva) + minutos(b.hasta) - minutos(b.hora)) : b.hasta;
    return { ...b, hora: nueva, hasta };
  });
}

// Bloques y comidas: ordenados por hora y con id (por si Claude escribió alguno sin id)
export function normalizar(lista, prefijo) {
  return (Array.isArray(lista) ? lista : [])
    .map((x, i) => ({ ...x, id: x.id || prefijo + i, ...(prefijo === 'b' ? { detalles: Array.isArray(x.detalles) ? x.detalles : [] } : {}) }))
    .sort((a, b) => minutos(a.hora) - minutos(b.hora));
}

// ¿Es «lo importante» del día? Estudio y negocio, sí; comidas y rezos, no; los demás, si el título lleva
// alguna de estas palabras (o una de la lista ajustes.datos.importantes). Un bloque puede forzarlo con "importante": true/false.
const PALABRAS = ['gimnasio', 'gym', 'entreno', 'examen', 'llamada', 'llamar', 'cita', 'medico', 'dentista', 'entrega', 'reunion', 'clase', 'tutoria'];
export function esImportante(b, extra = []) {
  if (b.importante === true) return true;
  if (b.importante === false) return false;
  if (b.tipo === 'comida' || b.tipo === 'rezo') return false;
  if (b.tipo === 'estudio' || b.tipo === 'negocio') return true;
  const t = sinTildes(b.titulo);
  return [...PALABRAS, ...extra.map(sinTildes)].some(p => p && t.includes(p));
}

// Resumen de un día: lo importante (y, si primero = true, también el primer bloque del día, sea lo que sea)
export function loImportante(bloques, { primero = false, extra = [] } = {}) {
  return bloques.filter((b, i) => (primero && i === 0) || esImportante(b, extra));
}

// Plan de varios días seguidos: { '2026-12-18': { bloques, comidas, hechos, tres, existe } }
// Si un día no tiene fila en dias, se usa su plantilla con las horas de rezo (existe = false).
export async function planes(desde, hasta) {
  const [dias, plantillas, rezos] = await Promise.all([
    leer('dias', { filtro: q => q.gte('fecha', desde).lte('fecha', hasta), cache: `dias:${desde}:${hasta}` }),
    leer('plantillas'),
    leer('rezos', { filtro: q => q.gte('fecha', desde).lte('fecha', hasta), cache: `rezos:${desde}:${hasta}` }),
  ]);
  const res = {};
  for (let f = desde; f <= hasta; f = sumarDias(f, 1)) {
    const d = dias.find(x => x.fecha === f);
    if (d) { res[f] = { bloques: normalizar(d.bloques, 'b'), comidas: normalizar(d.comidas, 'c'), hechos: d.hechos || {}, tres: d.tres || [], existe: true }; continue; }
    const p = plantillas.find(x => Number(x.dia_semana) === diaSemana(f));
    res[f] = { bloques: normalizar(conHorasDeRezo(p?.bloques ?? [], rezos.find(r => r.fecha === f)), 'b'), comidas: normalizar(p?.comidas ?? [], 'c'), hechos: {}, tres: [], existe: false };
  }
  return res;
}

// Estado de un bloque en «hechos»: true = hecho, "saltado" = no lo voy a hacer
export const estaHecho = (hechos, id) => hechos?.[id] === true;
export const estaSaltado = (hechos, id) => hechos?.[id] === 'saltado';

// Casillas: se gana el día con el 80 % de las casillas activas, redondeando hacia arriba
export const paraGanar = nActivas => Math.max(1, Math.ceil(nActivas * 0.8));

// Nombre de una casilla: {horas} se cambia por el límite de móvil vigente en esa fecha (ajustes.limites_movil)
export function nombreCasilla(h, f, ajustes = {}) {
  if (!h.nombre?.includes('{horas}')) return h.nombre ?? '';
  const lim = (ajustes.limites_movil || []).filter(l => l.desde <= f).sort((a, b) => a.desde < b.desde ? -1 : 1).pop();
  return h.nombre.replace('{horas}', lim ? lim.horas : '?');
}

// Gimnasio: la rutina de un bloque (por su nombre en el título) y si un día tiene gimnasio
const PALABRAS_GYM = ['gimnasio', 'gym', 'entreno'];
export function rutinaDeBloque(b, rutinas = []) {
  const t = sinTildes(b?.titulo || '');
  return rutinas.find(r => r.nombre && t.includes(sinTildes(r.nombre))) ?? null;
}
export const esBloqueDeGym = (b, rutinas = []) => {
  const t = sinTildes(b?.titulo || '');
  return PALABRAS_GYM.some(p => t.includes(p)) || Boolean(rutinaDeBloque(b, rutinas));
};
export const hayGimnasio = (bloques = [], rutinas = []) => bloques.some(b => esBloqueDeGym(b, rutinas));

// Meta de pasos que se ENSEÑA (barra, gráfica y «X of N days»). La casilla se tacha sola antes, al llegar a
// ajustes.datos.salud.tachar_pasos: eso lo hace guardar_salud en Supabase, no la app
export const metaPasos = ajustes => Number(ajustes?.salud?.meta_pasos) || 10000;
