// Pestaña «Hoy» (diseño «V2 · fusión mejorada»): tu día a la izquierda, lo de ahora en grande en el centro
// con 4 cifras, las 3 de hoy, progreso de la semana, casillas, comidas y llamadas.
// Ningún texto personal aquí: todo sale de la base de datos.
import { leer, guardar, borrar, crear, marcarHecho, llamarFuncion, sumarAgua } from './datos.js';
import { hoyISO, sumarDias, diaSemana, lunesDe, minutos, minutosAhora, deISO, MESES, MESES_CORTOS, DIAS, DIAS_PLURAL } from './fechas.js';
import { esc, nuevoId, num, abrirFormulario } from './ui.js';
import { entrada, entradaCentro, ajustarTitulo, sinMovimiento } from './movimiento.js';
import { conHorasDeRezo, normalizar, loImportante, planes, aHora, sinTildes, paraGanar, nombreCasilla, esBloqueDeGym, rutinaDeBloque, hayGimnasio, metaPasos } from './resumen.js';
import { enCurso as entrenoEnCurso } from './gimnasio.js';

const TIPOS = [['tu', 'you'], ['estudio', 'study'], ['comida', 'meal'], ['rezo', 'prayer'], ['negocio', 'business']];
const RESULTADOS = [['interesado', 'Interested'], ['otro_dia', 'Call another day'], ['no_coge', 'No answer'], ['no', 'Not interested']];
const ESTADOS = { pendiente: 'Pending', en_curso: 'In progress', hecho: 'Done' };
const SIGUIENTE = { pendiente: 'en_curso', en_curso: 'hecho', hecho: 'pendiente' };
const INICIALES = ['M', 'T', 'W', 'T', 'F', 'S', 'S'];
const CLAVE_PAUSA = 'app:pausa';         // la pausa y el descanso solo se recuerdan en este dispositivo
const CLAVE_DESCANSO = 'app:descanso';
const CLAVE_ULTIMO = 'app:ultimo-completado';   // para deshacer bien: qué se completó y si se adelantó lo siguiente
const MARGEN = 120;                       // si lo siguiente empieza en 2 minutos o menos, se salta directamente a ello

// Iconos dibujados con SVG (sin emojis)
const ICONO_EDITAR = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z"/></svg>';
const ICONO_TEL = '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M22 16.9v3a2 2 0 0 1-2.2 2 19.8 19.8 0 0 1-8.6-3.1 19.5 19.5 0 0 1-6-6A19.8 19.8 0 0 1 2.1 4.2 2 2 0 0 1 4.1 2h3a2 2 0 0 1 2 1.7c.1 1 .4 1.9.7 2.8a2 2 0 0 1-.5 2.1L8 9.9a16 16 0 0 0 6 6l1.3-1.3a2 2 0 0 1 2.1-.4c.9.3 1.8.6 2.8.7a2 2 0 0 1 1.7 2Z"/></svg>';
const CHECK = '<svg viewBox="0 0 16 16" aria-hidden="true"><path class="check" pathLength="1" d="M4 8.4l2.6 2.6L12 5.6"/></svg>';
const flechaSVG = d => `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${d}"/></svg>`;
const FLECHA_IZQ = flechaSVG('M15 18l-6-6 6-6'), FLECHA_DER = flechaSVG('M9 18l6-6-6-6');

const RECARGA = 3 * 60e3;                 // cada 3 minutos se vuelve a leer el día (por si Claude lo ha cambiado)

let raiz = null;
let base = null;                // el día de hoy (cambia a las 5:00)
let desp = 0;                   // qué día se ve: 0 = hoy, 1 = mañana, -1 = ayer…
let existe = false;             // si el día que se ve ya tiene su fila en Supabase
let fecha, dia, foco = '', habitos = [], marcas = {}, llamadas = [], ajustes = {};
let salud = null, saludAyer = null;   // saludAyer solo se lee en hoy: sus pasos salen mientras hoy aún no tiene
let agua = 0, rutinas = [];      // ml bebidos el día que se ve · rutinas del gimnasio (para saber si hay gimnasio)
// «Habla con tu app»: lo escrito sobrevive a los repintados; la conversación vive en la tabla chat_mensajes
let textoChat = '';
const chat = { conv: null, mensajes: [], pensando: false, gasto: null, cargado: false };
let siguiente = null;            // el día después del que se ve: { fecha, plan, eventos } para la tarjeta «Mañana»
let verCasillasDe = 0;          // 0 = hoy, 1 = ayer
let editandoCasillas = false;
let verEmpresas = false;
let recienMarcada = null;       // casilla que se acaba de tachar (para su animación)
let saliendo = false;           // el titular se está tachando y yéndose: no repintar mientras tanto
let verId = null;               // bloque que se está mirando con las flechas o desde «Tu día» (null = lo de ahora)
const abiertos = new Set();     // <details> abiertos (para no cerrarlos al repintar)

export async function montar(el) {
  raiz = el;
  raiz.addEventListener('click', alHacerClic);
  raiz.addEventListener('input', e => { if (e.target.name === 'chat') textoChat = e.target.value; });
  raiz.addEventListener('submit', e => { if (e.target.dataset.form === 'chat') { e.preventDefault(); enviarChat(); } });
  raiz.addEventListener('keydown', e => {   // Intro envía; Mayús + Intro, salto de línea
    if (e.target.name === 'chat' && e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); enviarChat(); }
  });
  raiz.addEventListener('toggle', e => {   // «toggle» no sube por el documento: se escucha en captura
    const k = e.target.dataset?.det;
    if (k) e.target.open ? abiertos.add(k) : abiertos.delete(k);
  }, true);
  addEventListener('resize', () => { if (!raiz.hidden) ajustarTitulo(raiz); });
  setInterval(tic, 1000);   // la cuenta atrás: lo único que se mueve en bucle
  setInterval(() => { if (document.visibilityState === 'visible' && !raiz.hidden) refrescar(); }, RECARGA);
  await refrescar();
  entrada(raiz);
  cargarChat();
}

// Ver un día concreto (desde la pestaña Semana): Hoy se abre en ese día
export async function verDia(f) {
  if (hoyISO() !== base) base = hoyISO();
  desp = Math.round((deISO(f) - deISO(base)) / 86400000);
  verId = null;
  await refrescar();
}

let leyendo = 0;
export async function refrescar() {
  if (!raiz) return;
  if (document.getElementById('dlg')?.open) return;   // no repintar mientras editas algo
  if (hoyISO() !== base) { base = hoyISO(); desp = 0; verId = null; }   // día nuevo: se vuelve a hoy y a lo de ahora
  fecha = sumarDias(base, desp);
  const turno = ++leyendo;
  const ds = diaSemana(fecha), lunes = lunesDe(fecha);
  const fSig = sumarDias(fecha, 1);
  const [filasDia, plantilla, rezos, sem, hab, hd, ll, aj, planSig, evSig, sal, ag, rts, salAyer] = await Promise.all([
    leer('dias', { filtro: q => q.eq('fecha', fecha), cache: 'dia:' + fecha }),
    leer('plantillas', { filtro: q => q.eq('dia_semana', ds), cache: 'plantilla:' + ds }),
    leer('rezos', { filtro: q => q.eq('fecha', fecha), cache: 'rezos:' + fecha }),
    leer('semanas', { filtro: q => q.eq('lunes', lunes), cache: 'semana:' + lunes }),
    leer('habitos', { orden: 'orden' }),
    leer('habitos_dia', { filtro: q => q.gte('fecha', sumarDias(fecha, -400)), cache: 'habitos_dia' }),
    leer('llamadas', { orden: 'orden' }),
    leer('ajustes'),
    planes(fSig, fSig),
    leer('eventos', { filtro: q => q.eq('fecha', fSig), cache: 'eventos:' + fSig }),
    leer('salud', { filtro: q => q.eq('fecha', fecha), cache: 'salud:' + fecha }),
    leer('agua', { filtro: q => q.eq('fecha', fecha), cache: 'agua:' + fecha }),
    leer('rutinas', { orden: 'orden' }),
    desp === 0 ? leer('salud', { filtro: q => q.eq('fecha', sumarDias(fecha, -1)), cache: 'salud:' + sumarDias(fecha, -1) }) : [],
  ]);
  if (turno !== leyendo || saliendo) return;   // llegó otra lectura más nueva, o el titular se está yendo
  dia = filasDia.find(d => d.fecha === fecha);
  existe = Boolean(dia);
  if (!dia) {
    const p = plantilla[0];
    const horasRezo = rezos.find(r => r.fecha === fecha);
    dia = { fecha, bloques: conHorasDeRezo(p?.bloques ?? [], horasRezo), comidas: p?.comidas ?? [], hechos: {}, nota: '', tres: [] };
    // Hoy se crea solo desde la plantilla si las horas de rezo vienen del servidor (si no, se guardaría
    // con las horas de la plantilla). «crear» nunca pisa un día que Claude ya haya escrito.
    // Los otros días (mañana…) no se crean al mirarlos: solo si tocas algo en ellos.
    if (p && desp === 0 && filasDia.servidor && plantilla.servidor && rezos.servidor) asegurarDia();
  }
  dia.bloques = normalizar(dia.bloques, 'b');
  dia.comidas = normalizar(dia.comidas, 'c');
  dia.hechos ??= {};
  dia.tres = Array.isArray(dia.tres) ? dia.tres : [];
  foco = sem.find(s => s.lunes === lunes)?.foco ?? '';
  habitos = hab.filter(h => h.activo !== false);
  marcas = Object.fromEntries(hd.map(f => [f.fecha, f.marcadas || {}]));
  llamadas = ll;
  ajustes = aj[0]?.datos ?? {};
  salud = sal.find(s => s.fecha === fecha) ?? null;
  saludAyer = salAyer.find(s => s.fecha === sumarDias(fecha, -1)) ?? null;
  agua = Number(ag.find(a => a.fecha === fecha)?.ml ?? 0);
  rutinas = rts;
  siguiente = { fecha: fSig, plan: planSig[fSig], eventos: evSig.filter(e => e.tipo !== 'cancelado') };
  pintar();
}

// ---------- El reloj del bloque actual ----------
const segundosAhora = () => minutosAhora() * 60 + new Date().getSeconds();
const dos = n => String(n).padStart(2, '0');
const hms = s => { s = Math.max(0, Math.floor(s)); return `${Math.floor(s / 3600)}:${dos(Math.floor(s / 60) % 60)}:${dos(s % 60)}`; };

// «Ahora» en segundos para el día que se ve: en un día pasado ya pasó todo; en uno futuro, aún nada
const segundosDelDia = () => desp < 0 ? 1e9 : desp > 0 ? -1 : segundosAhora();
const empieza = b => minutos(b.hora) * 60;
// Hecho o «no lo voy a hacer»: en los dos casos ya no está pendiente
const resuelto = id => Boolean(dia.hechos[id]);
const saltado = id => dia.hechos[id] === 'saltado';

// Último bloque que ya ha empezado (-1 si aún no ha empezado ninguno)
function indiceAhora() {
  const s = segundosDelDia();
  let k = -1;
  dia.bloques.forEach((b, i) => { if (empieza(b) <= s) k = i; });
  return k;
}

function leerPausa() {
  try { return JSON.parse(localStorage.getItem(CLAVE_PAUSA)); } catch { return null; }
}

// Cómo va el bloque i respecto a ahora: antes, en curso, terminado o sin hora de fin; segundos que quedan y parte hecha (0–1)
function infoDe(i) {
  const bs = dia.bloques, b = bs[i], sig = bs[i + 1];
  const ini = empieza(b), s = segundosDelDia();
  const finHora = b.hasta || sig?.hora || null;
  const fin = finHora ? minutos(finHora) * 60 : null;
  const base = { idx: i, b, sig, finHora };
  if (s < ini) return { ...base, modo: 'antes', restante: ini - s, p: 0 };
  if (fin === null || fin <= ini) return { ...base, modo: 'abierto', restante: null, p: null };
  if (s >= fin) return { ...base, modo: 'fin', restante: 0, p: 1 };
  const pausa = leerPausa();
  if (pausa?.fecha === fecha && pausa.id === b.id) return { ...base, modo: 'en', pausado: true, restante: pausa.restante, p: pausa.p };
  return { ...base, modo: 'en', restante: fin - s, p: (s - ini) / (fin - ini) };
}
const infoAhora = () => { const i = indiceAhora(); return i >= 0 ? infoDe(i) : null; };

// «tomorrow», «yesterday», «Friday 19»
function nombreDia(d = desp) {
  if (d === 0) return 'today';
  if (d === 1) return 'tomorrow';
  if (d === -1) return 'yesterday';
  const f = sumarDias(base, d);
  return `${DIAS[diaSemana(f) - 1]} ${deISO(f).getDate()}`;
}
const mayus = s => s.charAt(0).toUpperCase() + s.slice(1);
const deDia = () => 'for ' + nombreDia();   // «for today», «for Friday 19»

function textoEstado(a) {
  if (!a) return 'Today';
  if (desp > 0) return `${mayus(nombreDia())} · at ${esc(a.b.hora)}`;
  if (desp < 0) return `${mayus(nombreDia())} · left unticked`;
  if (a.modo === 'antes') return `Up next · starts in ${hms(a.restante)}`;
  if (a.modo === 'fin') return `Pending · was due to end at ${esc(a.finHora)}`;
  if (a.modo === 'abierto') return 'Now';
  return `Now · ${a.pausado ? 'paused · ' : ''}${hms(a.restante)} left`;
}

// ---------- Qué enseña el bloque central ----------
// bloque: lo de ahora (o lo primero del día) · libre: lo actual está hecho y sobra tiempo · descanso: descanso elegido
// proximo: lo actual está hecho y lo siguiente empieza en 2 minutos o menos · fin: hecho y no queda nada · vacio: día sin bloques
const leerDescanso = () => { try { return JSON.parse(localStorage.getItem(CLAVE_DESCANSO)); } catch { return null; } };
// ver: un bloque que se mira con las flechas o tocándolo en «Tu día» (no cambia nada)
function vistaCentro() {
  const v = vistaEnVivo();
  if (!verId) return v;
  const b = dia.bloques.find(x => x.id === verId);
  if (!b || idCentro(v) === verId) { verId = null; return v; }   // mirar lo de ahora = volver a ahora
  return { tipo: 'ver', a: v.a, b };
}
// Regla del centro: el primer bloque SIN tachar cuya hora ya ha pasado; si no hay ninguno, lo siguiente que toca.
// Si lo último empezado está tachado y lo siguiente tarda más de 2 minutos: «Hecho · te sobran…» (o el descanso).
function vistaEnVivo() {
  const bs = dia.bloques;
  if (!bs.length) return { tipo: 'vacio', a: null };
  const s = segundosDelDia();
  const pendiente = bs.findIndex(b => empieza(b) <= s && !resuelto(b.id));
  if (pendiente >= 0) return { tipo: 'bloque', a: infoDe(pendiente) };
  const iSig = bs.findIndex(b => empieza(b) > s && !resuelto(b.id));
  const idx = indiceAhora();
  if (idx < 0) return iSig >= 0 ? { tipo: 'bloque', a: infoDe(iSig) } : { tipo: 'fin', a: null };
  const a = infoDe(idx);
  if (iSig < 0) return { tipo: 'fin', a };
  const sig = bs[iSig], falta = empieza(sig) - s;
  if (falta <= MARGEN) return { tipo: 'proximo', a, sig, falta };
  const d = leerDescanso();
  return { tipo: d?.fecha === fecha && d.id === sig.id ? 'descanso' : 'libre', a, sig, falta };
}
// Id del bloque que está en grande (null si el centro dice «Hecho», «Descanso»…)
const idCentro = v => v.tipo === 'bloque' ? v.a.b.id : v.tipo === 'proximo' ? v.sig.id : v.tipo === 'ver' ? v.b.id : null;
const claveVista = v => `${desp}|${v.tipo}|${v.a?.b.id ?? ''}|${v.tipo === 'bloque' ? v.a.modo : ''}|${v.sig?.id ?? ''}|${v.b?.id ?? ''}`;

// Posición del bloque central en la lista (x,5 = entre dos bloques: «Hecho», «Descanso»…) para las flechas ‹ ›
function posicionCentro(v) {
  const id = idCentro(v);
  if (id) return dia.bloques.findIndex(b => b.id === id);
  return v.a ? v.a.idx + 0.5 : dia.bloques.length - 0.5;
}
const anteriorDe = v => Math.ceil(posicionCentro(v)) - 1;
const siguienteDe = v => Math.floor(posicionCentro(v)) + 1;

const leerUltimo = () => { try { return JSON.parse(localStorage.getItem(CLAVE_ULTIMO)); } catch { return null; } };
const mmss = s => { s = Math.max(0, Math.floor(s)); return `${dos(Math.floor(s / 60))}:${dos(s % 60)}`; };
const minutosTexto = s => { const m = Math.floor(s / 60); return `${m} ${m === 1 ? 'minute' : 'minutes'}`; };

function textoVista(v) {
  switch (v.tipo) {
    case 'ver': {
      const s = segundosDelDia(), ini = empieza(v.b), f = finDe(v.b), fin = f ? minutos(f) * 60 : null;
      const cuando = desp !== 0 ? `at ${esc(v.b.hora)}` : s < ini ? `starts in ${hms(ini - s)}` : fin !== null && s >= fin ? 'already passed' : 'happening now';
      return `Viewing · ${cuando}${saltado(v.b.id) ? ' · not doing it' : resuelto(v.b.id) ? ' · done' : ''}`;
    }
    case 'bloque': return textoEstado(v.a);
    case 'libre': return `Done · next up at ${v.sig.hora}`;
    case 'descanso': return `Break · ${hms(v.falta)} left`;
    case 'proximo': return `Up next · starts in ${mmss(v.falta)}`;
    case 'fin': return desp === 0 ? 'Done · that was the last thing today' : `${mayus(nombreDia())} · all ticked`;
    default: return 'Today';
  }
}

// Bloques que no se pueden adelantar: los rezos y los que empiezan como algún texto de ajustes.datos.hora_fija
const horaFija = b => b.tipo === 'rezo' || (ajustes.hora_fija || []).some(t => sinTildes(b.titulo).startsWith(sinTildes(t)));

let idxPintado = -1, vistaPintada = '';
function tic() {
  if (!raiz || raiz.hidden || !dia || saliendo) return;
  if (hoyISO() !== base) { refrescar(); return; }
  const v = vistaCentro();
  if (indiceAhora() !== idxPintado || claveVista(v) !== vistaPintada) { pintar(); entradaCentro(raiz); return; }
  const e = raiz.querySelector('#cuenta');
  if (e) e.textContent = textoVista(v);
  const sobran = raiz.querySelector('#sobran');
  if (sobran) sobran.textContent = minutosTexto(v.falta);
  const barra = raiz.querySelector('.bl.actual .barra i'), a = infoAhora();
  if (barra && a?.p != null) barra.style.setProperty('--p', a.p.toFixed(4));
}

// ---------- Cálculos ----------
// Se gana el día con el 80 % de las casillas activas, redondeando hacia arriba (con 9 casillas, 8)
const necesarias = () => paraGanar(habitos.length);
const marcadasEn = f => habitos.filter(h => marcas[f]?.[h.id] === true).length;
const ganado = f => habitos.length > 0 && marcadasEn(f) >= necesarias();
const estadoDe = t => t.estado || (t.hecho ? 'hecho' : 'pendiente');

// Un nombre puede llevar {horas}: se cambia por el límite de móvil vigente en esa fecha
const nombreHabito = (h, f) => nombreCasilla(h, f, ajustes);

function racha() {
  let i = ganado(hoyISO(0)) ? 0 : 1, r = 0;
  while (ganado(hoyISO(i))) { r++; i++; }
  return r;
}

function llamadasSemana() {
  const lunes = lunesDe(fecha);
  return llamadas.filter(l => l.resultado && l.fecha && l.fecha >= lunes).length;
}

const botonEditar = (acc, extra, etiqueta) => `<button type="button" class="editar" data-acc="${acc}" ${extra} aria-label="${esc(etiqueta)}">${ICONO_EDITAR}</button>`;

// ---------- Pintar ----------
function pintar() {
  raiz.classList.remove('entrando');   // repintar tras tocar algo nunca repite la entrada
  idxPintado = indiceAhora();
  const v = vistaCentro();
  vistaPintada = claveVista(v);
  // Si estás escribiendo en el chat, repintar no te quita el cursor
  const escribiendo = document.activeElement?.name === 'chat' ? document.activeElement.selectionStart : null;
  raiz.innerHTML = `${navDia()}<div class="hoy">
    ${tuDia(desp === 0 ? infoAhora() : null)}
    <div class="principal">
      ${centro(v)}
      ${tarjetaChat()}
      ${tarjetaManana()}
      <div class="dos">${tarjetaTres()}${tarjetaSemana()}</div>
      ${tarjetaAgua()}
      ${tarjetaCasillas()}
      <div class="dos">${tarjetaComidas()}${tarjetaLlamadas()}</div>
    </div>
  </div>`;
  recienMarcada = null;
  ajustarTitulo(raiz);
  if (escribiendo != null) { const t = raiz.querySelector('textarea[name=chat]'); t?.focus(); t?.setSelectionRange(escribiendo, escribiendo); }
  const lista = raiz.querySelector('.chat-lista');
  if (lista) lista.scrollTop = lista.scrollHeight;   // el chat siempre enseña lo último
  for (const m of chat.mensajes) m.recien = false;
}

// ----- ‹ jueves 17 de diciembre › para cambiar de día -----
function navDia() {
  const d = deISO(fecha);
  const texto = `${mayus(DIAS[diaSemana(fecha) - 1])} ${d.getDate()} ${MESES[d.getMonth()]}`;
  return `<nav class="dia-nav ap" aria-label="Change day">
    <button type="button" class="flecha flecha-mini" data-acc="dia" data-d="-1" aria-label="Previous day">${FLECHA_IZQ}</button>
    <p class="dia-nav-t"><span>${esc(texto)}</span>${Math.abs(desp) === 1 ? `<span class="etiqueta">${esc(nombreDia())}</span>` : ''}</p>
    <button type="button" class="flecha flecha-mini" data-acc="dia" data-d="1" aria-label="Next day">${FLECHA_DER}</button>
    ${desp ? '<button type="button" class="boton peq" data-acc="dia" data-d="0">Today</button>' : ''}
    ${chipSueno()}
  </nav>${pasosDia()}`;
}

// ----- Tipo de día según el sueño: ligero (menos de 6 h), normal (6 a 7 h) o completo (7 h o más) -----
const horasTexto = h => { const m = Math.round(Number(h) * 60); return `${Math.floor(m / 60)} h${m % 60 ? ' ' + (m % 60) + ' min' : ''}`; };
export const tipoDia = h => h == null ? null : Number(h) < 6 ? 'ligero' : Number(h) < 7 ? 'normal' : 'completo';
const NOMBRE_SUENO = { ligero: 'Light', normal: 'Normal', completo: 'Full' };
function chipSueno() {
  const t = tipoDia(salud?.horas_sueno);
  if (!t) return '';
  const fases = [['profundo', 'deep'], ['ligero', 'light'], ['rem', 'REM']].filter(([k]) => salud[k] != null).map(([k, n]) => `${horasTexto(salud[k])} ${n}`).join(' · ');
  return `<button type="button" class="chip-dia dia-${t}" data-acc="sueno" aria-label="${NOMBRE_SUENO[t]} day: you slept ${horasTexto(salud.horas_sueno)}${fases ? '. ' + fases : ''}">${NOMBRE_SUENO[t]} day · ${horasTexto(salud.horas_sueno)} of sleep</button>`;
}

// ----- Pasos del día con su barra hacia la meta. Si hoy aún no hay (los manda el atajo del iPhone), los de ayer con su etiqueta -----
function pasosDia() {
  const deAyer = desp === 0 && !salud?.pasos && saludAyer?.pasos != null;
  const n = deAyer ? saludAyer.pasos : salud?.pasos;
  if (n == null) return '';
  const meta = metaPasos(ajustes), p = Math.min(1, n / meta);
  return `<section class="pasos ap${deAyer ? ' de-ayer' : ''}" aria-label="Steps${deAyer ? ' yesterday' : ''}">
    <p class="pasos-n"><span data-contar="${n}" data-miles>${num(n)}</span></p>
    <p class="etiqueta">${deAyer ? '<span class="pasos-ayer">yesterday</span> ' : ''}steps</p>
    <p class="etiqueta pasos-meta">${n >= meta ? '<span class="cereza">✓</span> ' : ''}target ${num(meta)}</p>
    <div class="barra" role="progressbar" aria-label="Steps towards the target" aria-valuemin="0" aria-valuemax="${meta}" aria-valuenow="${Math.min(n, meta)}"><i style="--p:${p.toFixed(3)}"></i></div>
  </section>`;
}

// ----- Centro: lo de ahora en grande y las 4 cifras -----
function cifra(area, valor, resto, etiqueta) {
  return `<div class="cifra ap ${area === 'c3' || area === 'c4' ? 'der' : 'izq'}" style="grid-area:${area}">
    <p class="cifra-num"><span data-contar="${valor}">${valor}</span><span class="tenue">${resto}</span></p>
    <p class="etiqueta">${etiqueta}</p></div>`;
}

// «from 11:15 to 13:45» con el primer detalle delante, si lo hay
function fraseBloque(b, finHora, empieza) {
  const rango = empieza ? `starts at ${b.hora}` : finHora ? `from ${b.hora} to ${finHora}` : `from ${b.hora}`;
  const det = b.detalles[0];
  return det ? `${esc(det)}, ${esc(rango)}.` : `${esc(rango.charAt(0).toUpperCase() + rango.slice(1))}.`;
}
const finDe = b => b.hasta || dia.bloques[dia.bloques.indexOf(b) + 1]?.hora || null;
const botonCompletar = (b, h) => { const hecho = h === true; return  `<button type="button" class="boton principal-b" data-acc="hecho" data-id="${esc(b.id)}" aria-pressed="${!!hecho}">${hecho ? 'Completed · undo' : 'Complete block'}</button>`; };

function centro(v) {
  const nh = habitos.length, mh = marcadasEn(fecha), bs = dia.bloques;
  const hb = bs.filter(b => dia.hechos[b.id] === true).length, total = nh + bs.length - bs.filter(b => saltado(b.id)).length;
  const pct = total ? Math.round(100 * (mh + hb) / total) : 0, r = racha();
  const meta = ajustes.meta_llamadas || 10;
  const { a, sig } = v;
  let titulo, frase, botones, nota = '';
  const idSaltar = idCentro(v);
  const adelantar = () => {
    const fija = horaFija(sig);
    if (fija) nota = `<p class="etiqueta nota-fija">"${esc(sig.titulo)}" has a fixed time: it cannot be moved earlier.</p>`;
    return `<button type="button" class="boton principal-b" data-acc="adelantar" ${fija ? 'disabled' : ''}>Start the next one now</button>`;
  };
  switch (v.tipo) {
    case 'vacio':
      titulo = 'No blocks';
      frase = `Nothing planned for ${esc(nombreDia())} yet: add a block in "Your day" or ask Claude to write the day for you.`;
      botones = '<button type="button" class="boton principal-b" data-acc="nuevo-bloque">Add block</button>';
      break;
    case 'bloque': {
      const hecho = dia.hechos[a.b.id];
      titulo = a.b.titulo;
      frase = fraseBloque(a.b, a.finHora, a.modo === 'antes');
      botones = `${botonCompletar(a.b, hecho)}
        ${desp === 0 ? `<button type="button" class="boton" data-acc="pausar" ${a.modo === 'en' && !hecho ? '' : 'disabled'}>${a.pausado ? 'Resume' : 'Pause'}</button>` : ''}`;
      break;
    }
    case 'libre':
      titulo = 'Done';
      frase = `You have <span id="sobran">${minutosTexto(v.falta)}</span> to spare. Next: ${esc(sig.titulo)} at ${esc(sig.hora)}.`;
      botones = `${adelantar()}<button type="button" class="boton" data-acc="descanso">Break until ${esc(sig.hora)}</button>`;
      break;
    case 'descanso':
      titulo = 'Break';
      frase = `Then: ${esc(sig.titulo)} at ${esc(sig.hora)}.`;
      botones = `${adelantar()}<button type="button" class="boton" data-acc="fin-descanso">End the break</button>`;
      break;
    case 'proximo':
      titulo = sig.titulo;
      frase = fraseBloque(sig, finDe(sig), true);
      botones = botonCompletar(sig, false);
      break;
    case 'ver': {
      titulo = v.b.titulo;
      frase = fraseBloque(v.b, finDe(v.b), false);
      botones = `${botonCompletar(v.b, dia.hechos[v.b.id])}<button type="button" class="boton" data-acc="volver">Back to now</button>`;
      break;
    }
    case 'fin':
      titulo = 'Done';
      frase = 'That was the last thing today.';
      botones = '<button type="button" class="boton" data-acc="nuevo-bloque">Add block</button>';
      break;
  }
  titulo = titulo.replace(/[.\s]+$/, '');
  const letras = Array.from(titulo).map((c, i) => c === ' ' ? ' ' : `<span class="letra" style="--l:${i}">${esc(c)}</span>`).join('');
  return `<section class="centro" aria-label="Now">
    <div class="foco-centro ap" style="grid-area:centro">
      <p class="estado-ahora"><span class="punto" aria-hidden="true"></span><span id="cuenta">${textoVista(v)}</span></p>
      <div class="titulo-fila">
        ${v.tipo === 'vacio' ? '' : `<button type="button" class="flecha flecha-mini" data-acc="mirar" data-i="${anteriorDe(v)}" aria-label="Previous block" ${anteriorDe(v) < 0 ? 'disabled' : ''}>${FLECHA_IZQ}</button>`}
        <h1 class="titulo-ahora" aria-label="${esc(titulo)}"><span class="titulo-texto" aria-hidden="true">${letras}<span class="letra punto-final" style="--l:${Array.from(titulo).length}">.</span></span></h1>
        ${v.tipo === 'vacio' ? '' : `<button type="button" class="flecha flecha-mini" data-acc="mirar" data-i="${siguienteDe(v)}" aria-label="Next block" ${siguienteDe(v) >= dia.bloques.length ? 'disabled' : ''}>${FLECHA_DER}</button>`}
      </div>
      <span class="linea" aria-hidden="true"></span>
      <p class="entradilla">${frase}</p>
      <div class="botones">${botones}</div>
      ${enlaceGym(v)}
      ${idSaltar ? `<button type="button" class="enlace saltar" data-acc="saltar" data-id="${esc(idSaltar)}">${saltado(idSaltar) ? 'I will do it after all' : 'I am not doing it'}</button>` : ''}
      ${nota}
    </div>
    ${cifra('c1', mh, '/' + nh, 'checkboxes done')}
    ${cifra('c2', pct, '%', 'of the day')}
    ${cifra('c3', r, '', 'day streak')}
    ${cifra('c4', llamadasSemana(), '/' + meta, 'calls this week')}
  </section>`;
}

// ----- Tu día (columna izquierda) -----
function tuDia(a) {
  const bs = dia.bloques, nombreDias = DIAS_PLURAL[diaSemana(fecha) - 1];
  const filas = bs.map((b, i) => {
    const hecho = dia.hechos[b.id] === true, sal = saltado(b.id), actual = a && i === a.idx && a.modo !== 'antes';
    const det = b.detalles.length || b.motivo
      ? `<details data-det="${esc(b.id)}"${abiertos.has(b.id) ? ' open' : ''}><summary>Details</summary>
          ${b.detalles.length ? `<ul>${b.detalles.map(d => `<li>${esc(d)}</li>`).join('')}</ul>` : ''}${b.motivo ? `<p class="motivo">${esc(b.motivo)}</p>` : ''}</details>` : '';
    return `<li class="bl${hecho ? ' hecho' : ''}${hecho && b.id === recienMarcada ? ' recien' : ''}${sal ? ' saltado' : ''}${actual ? ' actual' : ''}${b.id === verId ? ' viendo' : ''}">
      <div class="bl-fila">
        <button type="button" class="bl-check" data-acc="hecho" data-id="${esc(b.id)}" aria-pressed="${hecho}" aria-label="${hecho ? 'Unmark' : 'Mark as done'}: ${esc(b.titulo)}"><span class="bl-c">${CHECK}</span></button>
        <button type="button" class="bl-tick" data-acc="ver" data-id="${esc(b.id)}" aria-label="Show in the centre: ${esc(b.titulo)}">
          <span class="bl-h">${esc(b.hora)}</span><span class="bl-t">${esc(b.titulo)}${sal ? '<span class="bl-s"> · not doing it</span>' : ''}</span>
        </button>
        ${botonEditar('editar-bloque', `data-id="${esc(b.id)}"`, 'Edit ' + b.titulo)}
      </div>
      ${actual && a.p !== null ? `<div class="barra" aria-hidden="true"><i style="--p:${a.p.toFixed(4)}"></i></div>` : ''}
      ${det}
    </li>`;
  }).join('');
  return `<aside class="tarjeta tu-dia ap" aria-label="Your day">
    <div class="tarjeta-cab"><h2>Your day</h2><span class="etiqueta">${bs.filter(b => dia.hechos[b.id] === true).length} of ${bs.filter(b => !saltado(b.id)).length}</span></div>
    ${bs.length ? `<ol class="bloques">${filas}</ol>` : `<p class="vacio">No blocks yet. Add one, save a template for ${esc(nombreDias)} or ask Claude to write the day for you.</p>`}
    <div class="acciones">
      <button type="button" class="boton peq" data-acc="nuevo-bloque">Add block</button>
      ${bs.length ? `<button type="button" class="enlace" data-acc="guardar-plantilla">Use as the template for ${esc(nombreDias)}</button>
      <button type="button" class="enlace" data-acc="desmarcar">Unmark all</button>` : ''}
    </div>
  </aside>`;
}

// ----- Mañana: el primer bloque del día siguiente y luego solo lo importante (más sus eventos) -----
const NOMBRE_EVENTO = { examen: 'Exam', entrega: 'Deadline', cita: 'Appointment', otro: 'Event' };
function tarjetaManana() {
  if (!siguiente?.plan) return '';
  const { plan, eventos, fecha: f } = siguiente, d = deISO(f);
  const filas = [
    ...loImportante(plan.bloques, { primero: true, extra: ajustes.importantes || [] })
      .map(b => ({ orden: minutos(b.hora), html: `<span class="bl-h">${esc(b.hora)}</span><span class="res-t">${esc(b.titulo)}</span>` })),
    ...eventos.map(e => {
      const h = e.hora ? String(e.hora).slice(0, 5) : null;
      return { orden: h ? minutos(h) : -1, html: `<span class="bl-h">${h ? esc(h) : 'all day'}</span><span class="res-t">${esc(e.titulo)}</span><span class="tipo-pill t-${esc(e.tipo)}">${NOMBRE_EVENTO[e.tipo] || 'Event'}</span>` };
    }),
  ].sort((a, b) => a.orden - b.orden);
  return `<section class="tarjeta ap manana" aria-label="Summary of the next day">
    <div class="tarjeta-cab"><h2>${esc(mayus(nombreDia(desp + 1)))}</h2><span class="etiqueta">${DIAS[diaSemana(f) - 1]} ${d.getDate()}${plan.existe ? '' : ' · from the template'}</span></div>
    ${filas.length ? `<ol class="resumen">${filas.map(x => `<li>${x.html}</li>`).join('')}</ol>` : '<p class="vacio">Nothing yet.</p>'}
    <div class="acciones"><button type="button" class="boton peq" data-acc="dia" data-d="1">See ${desp === 0 ? 'tomorrow' : 'that day'} in full</button></div>
  </section>`;
}

// ----- Habla con tu app: chat con Claude que lee y cambia la app (función de Supabase «asistente») -----
// Precio de Haiku 5.5 (dólares por millón de tokens) para el gasto aproximado del mes
const PRECIO = { entrada: 0.10, salida: 0.50 };
const gastoDe = filas => filas.reduce((s, f) => s + ((f.entrada || 0) * PRECIO.entrada + (f.salida || 0) * PRECIO.salida) / 1e6, 0);
function nuevaConv() {
  const id = crypto.randomUUID();
  localStorage.setItem('chat:conv', JSON.stringify({ id, creada: Date.now() }));
  return id;
}

// La conversación que toca: la del último mensaje, salvo que en este móvil se haya empezado una nueva después
async function cargarChat() {
  const [ult, mes] = await Promise.all([
    leer('chat_mensajes', { filtro: q => q.order('id', { ascending: false }).limit(1), cache: 'chat:ultimo' }),
    leer('chat_mensajes', { filtro: q => q.gte('creado', hoyISO().slice(0, 7) + '-01'), cache: 'chat:mes' }),
  ]);
  let local = null;
  try { local = JSON.parse(localStorage.getItem('chat:conv')); } catch { /* nada guardado */ }
  const u = ult[0];
  chat.conv = local?.id && (!u || local.creada > Date.parse(u.creado)) ? local.id : (u?.conversacion ?? nuevaConv());
  const filas = u || local?.id ? await leer('chat_mensajes', {
    filtro: q => q.eq('conversacion', chat.conv).order('id', { ascending: false }).limit(40), cache: 'chat:conv',
  }) : [];
  if (!chat.pensando) chat.mensajes = filas.slice().reverse().map(f => ({ id: f.id, rol: f.rol, texto: f.texto, propuesta: f.propuesta, estado: f.estado }));
  chat.gasto = gastoDe(mes);
  chat.cargado = true;
  if (raiz && !saliendo) pintar();
}

function tarjetaChat() {
  const msgs = chat.mensajes.map(m => `<li class="chat-m ${m.rol === 'usuario' ? 'yo' : 'app'}${m.error ? ' error' : ''}${m.recien ? ' recien' : ''}">
      <p>${esc(m.texto)}</p>${propuestaHTML(m)}${m.hecho?.length ? `<small class="chat-hecho">${m.hecho.map(h => '✓ ' + esc(h)).join('<br>')}</small>` : ''}</li>`).join('');
  return `<section class="tarjeta ap chat" aria-label="Talk to your app">
    <div class="tarjeta-cab"><h2>Talk to your app</h2>
      ${chat.mensajes.length ? '<button type="button" class="enlace" data-acc="chat-nueva">New conversation</button>' : ''}</div>
    ${chat.mensajes.length || chat.pensando ? `<ol class="chat-lista" aria-live="polite">${msgs}
      ${chat.pensando ? '<li class="chat-m app pensando"><p>Thinking…</p></li>' : ''}</ol>`
      : '<p class="etiqueta chat-vacio">Ask for anything: "I ate a 4-egg omelette", "move the gym to 21:00", "add a networking exam on Tuesday at 9:00", "what\'s next?"</p>'}
    <form class="chat-form" data-form="chat">
      <label class="campo"><textarea name="chat" aria-label="Message for your app" rows="2" maxlength="2000"
        placeholder="I ate a 4-egg omelette…" ${chat.pensando ? 'disabled' : ''}>${esc(textoChat)}</textarea></label>
      <button type="submit" class="boton peq" ${chat.pensando ? 'disabled' : ''}>Send</button>
    </form>
    <p class="etiqueta chat-gasto">${chat.gasto == null ? '' : `This month's spend ≈ $${num(chat.gasto, 3)} · `}Claude Haiku 5.5</p>
  </section>`;
}

// Los cambios que propone Claude: nada se guarda hasta pulsar Aplicar
function propuestaHTML(m) {
  const lineas = m.propuesta?.resumen;
  if (!lineas?.length) return '';
  const pend = m.estado === 'pendiente', ocupado = m.aplicando || chat.pensando;
  const pie = pend
    ? `<div class="chat-acc"><button type="button" class="boton peq principal-b" data-acc="chat-aplicar" data-id="${m.id}" ${ocupado ? 'disabled' : ''}>${m.aplicando ? 'Applying…' : 'Apply'}</button>
        <button type="button" class="boton peq" data-acc="chat-cancelar" data-id="${m.id}" ${ocupado ? 'disabled' : ''}>Cancel</button></div>`
    : `<small class="chat-estado ${m.estado || ''}">${{ aplicada: '✓ Applied', cancelada: 'Cancelled: nothing was saved', fallida: 'Could not apply' }[m.estado] || ''}</small>`;
  return `<ul class="chat-prop${pend ? '' : ' cerrada'}">${lineas.map(l => `<li>${esc(l)}</li>`).join('')}</ul>${pie}`;
}

async function resolverPropuesta(id, aplicar) {
  const m = chat.mensajes.find(x => String(x.id) === String(id));
  if (!m || m.estado !== 'pendiente' || m.aplicando) return;
  m.aplicando = true; pintar();
  const r = await llamarFuncion('asistente', aplicar ? { aplicar: m.id } : { cancelar: m.id });
  m.aplicando = false;
  if (r?.estado) m.estado = r.estado;
  else if (r?.error === 'ya_resuelta') m.estado = 'aplicada';
  if (r?.hecho?.length) m.hecho = r.hecho;
  if (r && !r.ok && r.mensaje) chat.mensajes.push({ rol: 'asistente', texto: r.mensaje, error: true, recien: true });
  // Refrescar en pantalla lo que haya cambiado, sin recargar la página
  if (aplicar && r?.tocado?.length) {
    if (r.tocado.some(t => /^(entrenos|series|rutinas)/.test(t))) window.dispatchEvent(new CustomEvent('entreno-terminado'));
    await refrescar();
  } else pintar();
}

async function enviarChat() {
  const m = textoChat.trim();
  if (!m || chat.pensando) return;
  if (!chat.conv) chat.conv = nuevaConv();
  chat.mensajes.push({ rol: 'usuario', texto: m, recien: true });
  textoChat = ''; chat.pensando = true; pintar();
  raiz.querySelector('textarea[name=chat]')?.blur();
  // La hora de ahora y el día que estás viendo (hoy, mañana o el que sea)
  const r = await llamarFuncion('asistente', { mensaje: m, fecha, hoy: hoyISO(), ahora: aHora(minutosAhora()), conversacion: chat.conv });
  chat.pensando = false;
  const textos = { falta_clave: 'The Claude key is missing. Add the ANTHROPIC_API_KEY secret in Supabase (Edge Functions › Secrets).' };
  chat.mensajes.push(r?.ok
    ? { id: r.id, rol: 'asistente', texto: r.texto, propuesta: r.propuesta, estado: r.estado, recien: true }
    : { rol: 'asistente', texto: textos[r?.error] || r?.mensaje || 'That did not work. Try again.', hecho: r?.hecho, error: true, recien: true });
  if (typeof r?.gasto_mes === 'number') chat.gasto = r.gasto_mes;
  pintar();
}

function nuevaConversacion() {
  if (chat.pensando) return;
  chat.conv = nuevaConv(); chat.mensajes = []; textoChat = '';
  pintar();
}

// ----- Gimnasio: si lo del centro es el gimnasio, un enlace para apuntar el entreno en directo -----
function enlaceGym(v) {
  if (desp !== 0) return '';
  const b = v.tipo === 'bloque' ? v.a.b : v.tipo === 'proximo' ? v.sig : v.tipo === 'ver' ? v.b : null;
  const curso = entrenoEnCurso();
  if (!curso && !(b && esBloqueDeGym(b, rutinas))) return '';
  const r = b ? rutinaDeBloque(b, rutinas) : null;
  return `<button type="button" class="boton gym-entrar" data-acc="gym" data-id="${esc(r?.id ?? '')}">${curso ? `Continue the ${esc(curso.nombre)} workout` : r ? `Start the ${esc(r.nombre)} workout` : 'Start workout'}</button>`;
}

// ----- Agua: +250 / +500 ml y deshacer. La casilla del agua se tacha sola al llegar a la meta del día -----
const metaAgua = () => hayGimnasio(dia.bloques, rutinas) ? (ajustes.agua?.meta_gimnasio ?? 4000) : (ajustes.agua?.meta ?? 3500);
const claveDeshacer = () => 'app:agua-deshacer:' + fecha;
const vasos = () => { try { return JSON.parse(localStorage.getItem(claveDeshacer())) || []; } catch { return []; } };
const litros = ml => num(ml / 1000, 2);
function tarjetaAgua() {
  if (desp > 0) return '';
  const meta = metaAgua(), p = Math.min(1, agua / meta), gym = hayGimnasio(dia.bloques, rutinas);
  return `<section class="tarjeta ap agua" aria-label="Water">
    <div class="tarjeta-cab"><h2>Water</h2><span class="etiqueta">target ${litros(meta)} L${gym ? ' · gym day' : ''}</span></div>
    <p class="agua-cifra"><span class="agua-l">${litros(agua)}</span><span class="agua-de"> / ${litros(meta)} L</span>${agua >= meta ? ' <span class="etiqueta cereza">reached</span>' : ''}</p>
    <div class="barra agua-barra" role="progressbar" aria-label="Water drunk" aria-valuemin="0" aria-valuemax="${meta}" aria-valuenow="${agua}"><i style="--p:${p.toFixed(3)}"></i></div>
    <div class="agua-bot">
      <button type="button" class="boton" data-acc="agua" data-ml="250">+250 ml</button>
      <button type="button" class="boton" data-acc="agua" data-ml="500">+500 ml</button>
      <button type="button" class="enlace" data-acc="agua-deshacer" ${vasos().length ? '' : 'disabled'}>Undo</button>
    </div>
  </section>`;
}
function cambiarAgua(ml) {
  const meta = metaAgua(), antes = agua;
  agua = Math.max(0, agua + ml);
  sumarAgua(fecha, agua - antes, meta);
  // Lo mismo que hará Supabase con la casilla (así se ve ya y no se pisa al tachar otra)
  const id = ajustes.agua?.casilla ?? 'agua';
  if (habitos.some(h => h.id === id)) {
    const m = { ...(marcas[fecha] || {}) };
    if (agua >= meta && antes < meta) { m[id] = true; recienMarcada = id; }
    if (agua < meta && antes >= meta) delete m[id];
    marcas[fecha] = m;
  }
  pintar();
}

// ----- Las 3 de hoy -----
function tarjetaTres() {
  const filas = [0, 1, 2].map(i => {
    const t = dia.tres[i];
    if (!t?.texto) return `<li><button type="button" class="tres vacia" data-acc="editar-tres"><span class="tres-n">${i + 1}</span><span class="tres-t">Write the ${['first', 'second', 'third'][i]}</span></button></li>`;
    const e = estadoDe(t);
    return `<li><button type="button" class="tres ${e}" data-acc="tres" data-i="${i}" aria-label="${esc(t.texto)}: ${ESTADOS[e]}. Tap to change">
      <span class="tres-n">${i + 1}</span><span class="tres-t">${esc(t.texto)}</span><span class="tres-e">${ESTADOS[e]}</span></button></li>`;
  }).join('');
  return `<section class="tarjeta ap">
    <div class="tarjeta-cab"><h2>Top 3 ${esc(deDia())}</h2>${botonEditar('editar-tres', '', 'Edit the top 3')}</div>
    <ol class="lista-tres">${filas}</ol>
  </section>`;
}

// ----- Progreso de la semana: % de casillas de los últimos 7 días -----
function tarjetaSemana() {
  const n = habitos.length;
  const dias = [6, 5, 4, 3, 2, 1, 0].map(k => hoyISO(k));
  const vals = dias.map(f => n ? Math.round(100 * marcadasEn(f) / n) : 0);
  const media = Math.round(vals.reduce((s, v) => s + v, 0) / 7);
  const W = 300, H = 96, arriba = 8, abajo = 6;
  const x = i => (i * W / 6).toFixed(1), y = v => (arriba + (100 - v) / 100 * (H - arriba - abajo)).toFixed(1);
  const linea = vals.map((v, i) => `${i ? 'L' : 'M'}${x(i)} ${y(v)}`).join(' ');
  const area = `${linea} L${W} ${H} L0 ${H} Z`;
  const puntos = vals.map((v, i) => {
    const d = deISO(dias[i]);
    return `<circle class="zona" cx="${x(i)}" cy="${y(v)}" r="14"><title>${DIAS[diaSemana(dias[i]) - 1]} ${d.getDate()} ${MESES_CORTOS[d.getMonth()]}: ${v} %</title></circle>`;
  }).join('');
  return `<section class="tarjeta ap">
    <div class="tarjeta-cab"><h2>This week</h2></div>
    <button type="button" class="foco-semana${foco ? '' : ' vacio'}" data-acc="editar-foco"><span class="etiqueta">Focus of the week</span><span class="foco-t">${foco ? esc(foco) : 'Tap to write it'}</span></button>
    <p class="cifra-semana"><span data-contar="${media}">${media}</span><span class="tenue">%</span></p>
    <p class="etiqueta">checkbox average, last 7 days</p>
    <svg class="grafica" viewBox="0 0 ${W} ${H}" role="img" aria-label="Checkboxes per day: ${vals.join(', ')} percent">
      <defs><linearGradient id="grad-area" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="var(--acc)" stop-opacity=".28"/><stop offset="1" stop-color="var(--acc)" stop-opacity="0"/></linearGradient></defs>
      <line class="base" x1="0" y1="${H - abajo}" x2="${W}" y2="${H - abajo}"/>
      <path class="graf-area" d="${area}" fill="url(#grad-area)"/>
      <path class="graf-linea" pathLength="1" d="${linea}"/>
      ${puntos}
      <circle class="graf-punto" cx="${x(6)}" cy="${y(vals[6])}" r="4"/>
    </svg>
    <div class="dias-graf" aria-hidden="true">${dias.map((f, i) => `<span${i === 6 ? ' class="es-hoy"' : ''}>${i === 6 ? 'today' : INICIALES[diaSemana(f) - 1]}</span>`).join('')}</div>
  </section>`;
}

// ----- Casillas del día -----
function tarjetaCasillas() {
  if (!habitos.length) return `<section class="tarjeta ap"><h2>Daily checkboxes</h2><p class="vacio">No checkboxes yet. Add the first one (water, steps…).</p>
    <div class="acciones"><button type="button" class="boton peq" data-acc="nuevo-habito">Add checkbox</button></div></section>`;
  const f = hoyISO(verCasillasDe), n = marcadasEn(f), need = necesarias(), r = racha();
  const total = Object.keys(marcas).filter(ganado).length;
  return `<section class="tarjeta ap">
    <div class="tarjeta-cab"><h2>Daily checkboxes</h2><span class="etiqueta">streak ${r} ${r === 1 ? 'day' : 'days'} · ${total} won</span></div>
    <div class="fila-entre">
      <div class="seg">
        <button type="button" data-acc="casillas-de" data-v="0" aria-pressed="${verCasillasDe === 0}">Today</button>
        <button type="button" data-acc="casillas-de" data-v="1" aria-pressed="${verCasillasDe === 1}">Yesterday</button>
      </div>
      <button type="button" class="enlace" data-acc="editar-casillas">${editandoCasillas ? 'Done' : 'Edit'}</button>
    </div>
    <p class="etiqueta">${n} of ${habitos.length} · ${n >= need ? 'day won' : `${need - n} more to win the day`}</p>
    <div class="pildoras${editandoCasillas ? ' editando' : ''}">${habitos.map(h => {
      const on = marcas[f]?.[h.id] === true, nombre = esc(nombreHabito(h, f));
      return editandoCasillas
        ? `<button type="button" class="pildora" data-acc="editar-habito" data-id="${esc(h.id)}"><span class="pil-icono">${ICONO_EDITAR}</span>${nombre}</button>`
        : `<button type="button" class="pildora${on && h.id === recienMarcada ? ' recien' : ''}" data-acc="casilla" data-id="${esc(h.id)}" aria-pressed="${on}">
            <span class="pil-c" aria-hidden="true">${CHECK}<span class="onda"></span></span>${nombre}</button>`;
    }).join('')}</div>
    ${editandoCasillas ? '<div class="acciones"><button type="button" class="boton peq" data-acc="nuevo-habito">Add checkbox</button></div>' : ''}
    <details data-det="calendario"${abiertos.has('calendario') ? ' open' : ''}><summary>5-week calendar</summary>${calendario()}</details>
  </section>`;
}

function calendario() {
  const hoy = hoyISO(), inicio = sumarDias(lunesDe(hoy), -28);
  let celdas = '';
  for (let j = 0; j < 35; j++) {
    const f = sumarDias(inicio, j), d = deISO(f);
    if (f > hoy) { celdas += '<span class="cd fut"></span>'; continue; }
    const m = marcadasEn(f), cl = ganado(f) ? 'g' : m >= necesarias() - 2 && m > 0 ? 'm' : m > 0 ? 'l' : 'e';
    celdas += `<span class="cd ${cl}${f === hoy ? ' hoy' : ''}" title="${d.getDate()} ${MESES_CORTOS[d.getMonth()]}: ${m} of ${habitos.length}">${d.getDate()}</span>`;
  }
  return `<div class="calh">${INICIALES.map(l => `<span>${l}</span>`).join('')}</div>
    <div class="cal">${celdas}</div>
    <div class="leyenda"><span><i class="g"></i>Won</span><span><i class="m"></i>Close</span><span><i class="l"></i>Far</span></div>`;
}

// ----- Comidas -----
function tarjetaComidas() {
  const cs = dia.comidas, kcal = cs.reduce((s, c) => s + (Number(c.kcal) || 0), 0), prot = cs.reduce((s, c) => s + (Number(c.proteina) || 0), 0);
  return `<section class="tarjeta ap">
    <div class="tarjeta-cab"><h2>Meals ${esc(deDia())}</h2>${cs.length ? `<span class="etiqueta">${num(kcal)} kcal · ${num(prot)} g prot.</span>` : ''}</div>
    ${cs.length ? `<ol class="bloques comidas">${cs.map(c => {
      const hecho = !!dia.hechos[c.id];
      return `<li class="bl${hecho ? ' hecho' : ''}">
        <div class="bl-fila">
          <button type="button" class="bl-tick" data-acc="hecho" data-id="${esc(c.id)}" aria-pressed="${hecho}"><span class="bl-h">${esc(c.hora)}</span><span class="bl-t">${esc(c.titulo)}</span></button>
          ${botonEditar('editar-comida', `data-id="${esc(c.id)}"`, 'Edit ' + c.titulo)}
        </div>
        ${c.texto && !hecho ? `<p class="bl-txt">${esc(c.texto)}</p>` : ''}
        ${(c.kcal || c.proteina) && !hecho ? `<p class="bl-txt tenue">${c.kcal ? num(c.kcal) + ' kcal' : ''}${c.kcal && c.proteina ? ' · ' : ''}${c.proteina ? num(c.proteina) + ' g protein' : ''}</p>` : ''}
      </li>`;
    }).join('')}</ol>` : `<p class="vacio">No meals for ${esc(nombreDia())} yet.</p>`}
    <div class="acciones"><button type="button" class="boton peq" data-acc="nueva-comida">Add meal</button></div>
  </section>`;
}

// ----- Llamadas -----
function enlaceTel(t) {
  const d = String(t).replace(/[^\d+]/g, '');
  return /^[6-9]\d{8}$/.test(d) ? '+34' + d : d;
}

function tarjetaLlamadas() {
  const meta = ajustes.meta_llamadas || 10, n = llamadasSemana();
  const guion = (ajustes.guion || '').trim(), pendientes = llamadas.filter(l => !l.resultado).length;
  return `<section class="tarjeta ap">
    <div class="tarjeta-cab"><h2>Calls</h2><span class="etiqueta">${n} of ${meta} this week</span></div>
    <div class="barra" aria-hidden="true"><i style="--p:${Math.min(1, n / meta).toFixed(3)}"></i></div>
    <p class="etiqueta">${llamadas.length ? `${llamadas.length} ${llamadas.length === 1 ? 'company' : 'companies'} on the list · ${pendientes} not called` : 'No companies on the list yet.'}</p>
    <div class="acciones"><button type="button" class="boton peq" data-acc="ver-empresas" aria-expanded="${verEmpresas}">${verEmpresas ? 'Hide companies' : 'Show companies and script'}</button></div>
    ${verEmpresas ? `
      ${llamadas.length ? `<ul class="empresas">${llamadas.map(l => `<li>
          <div class="nm"><span>${esc(l.empresa)}</span>
            <span class="nm-der">${l.telefono ? `<a href="tel:${esc(enlaceTel(l.telefono))}">${ICONO_TEL} ${esc(l.telefono)}</a>` : ''}
            ${botonEditar('editar-empresa', `data-id="${esc(l.id)}"`, 'Edit ' + l.empresa)}</span></div>
          <div class="seg rs">${RESULTADOS.map(([v, t]) => `<button type="button" data-acc="resultado" data-id="${esc(l.id)}" data-v="${v}" aria-pressed="${l.resultado === v}">${t}</button>`).join('')}</div>
        </li>`).join('')}</ul>` : ''}
      ${guion ? `<div class="guion"><p class="etiqueta">What to say</p>${guion.split('\n').filter(Boolean).map(x => `<p>${esc(x)}</p>`).join('')}</div>` : ''}
      <div class="acciones">
        <button type="button" class="enlace" data-acc="nueva-empresa">Add company</button>
        <button type="button" class="enlace" data-acc="editar-guion">${guion ? 'Edit script' : 'Write script'}</button>
      </div>` : ''}
  </section>`;
}

// ---------- Acciones ----------
// ---------- Guardar sin pisar lo que haya escrito Claude ----------
// El día que se ve, si aún no existe en Supabase, se crea (sin pisar nada) antes de guardar en él
function asegurarDia() {
  if (existe) return;
  crear('dias', { fecha, bloques: dia.bloques, comidas: dia.comidas, hechos: {}, nota: '', tres: [] });
  existe = true;
}

// Tachar (true), «no lo voy a hacer» ("saltado") o quitar (null): solo viaja esa clave de «hechos»
function ponerHecho(id, valor) {
  asegurarDia();
  if (valor == null) delete dia.hechos[id]; else dia.hechos[id] = valor;
  marcarHecho(fecha, id, valor);
}

// Cambia bloques, comidas o «las 3» partiendo de lo último que hay en Supabase (por si Claude lo ha cambiado
// desde que se abrió la página) y guarda SOLO esa columna. cambio(lista) devuelve la lista nueva y trabaja por id.
async function cambiarDia(campo, cambio) {
  const f = fecha;
  const filas = await leer('dias', { filtro: q => q.eq('fecha', f), cache: 'dia:' + f });
  if (f !== fecha) return;   // se cambió de día mientras se leía
  const fresco = filas.find(d => d.fecha === f);
  if (fresco) {
    existe = true;
    dia.bloques = normalizar(fresco.bloques, 'b');
    dia.comidas = normalizar(fresco.comidas, 'c');
    dia.hechos = fresco.hechos || {};
    dia.tres = Array.isArray(fresco.tres) ? fresco.tres : [];
  }
  const nueva = cambio(dia[campo]);
  dia[campo] = campo === 'tres' ? nueva : normalizar(nueva, campo === 'bloques' ? 'b' : 'c');
  asegurarDia();
  guardar('dias', { fecha: f, [campo]: dia[campo] });
  if (!saliendo) pintar();   // si el titular se está yendo, ya repinta él al acabar
}

// valor: true (hecho) o "saltado" (no lo voy a hacer). Si ya tenía ese valor, se quita.
function alternarHecho(id, valor = true) {
  const v = vistaCentro();
  const enCentro = idCentro(v) === id;
  const esBloque = dia.bloques.some(b => b.id === id);
  const antes = dia.hechos[id];
  verId = null;   // al tachar o destachar, el centro vuelve siempre a la regla de «lo de ahora»
  if (antes !== valor) {   // tachar, o pasar de saltado a hecho (o al revés)
    ponerHecho(id, valor);
    if (esBloque && desp === 0 && valor === true) localStorage.setItem(CLAVE_ULTIMO, JSON.stringify({ fecha, id }));
    if (esBloque && valor === true) recienMarcada = id;   // su fila se anima al tacharla
    if (esBloque && (valor === true || antes === true)) unirTres(id, valor === true);
    if (enCentro) salirYPintar(); else pintar();
    return;
  }
  // desmarcar
  ponerHecho(id, null);
  if (esBloque && antes === true) unirTres(id, false);
  const u = leerUltimo();
  if (!esBloque || u?.fecha !== fecha || u.id !== id) { pintar(); return; }
  // Es el último que completaste: el centro vuelve a él y, si se había adelantado lo siguiente, vuelve a su hora
  localStorage.removeItem(CLAVE_ULTIMO);
  if (idCentro(vistaCentro()) !== id) verId = id;
  if (u.adelanto) {
    const ad = u.adelanto;
    cambiarDia('bloques', bs => bs.map(b => {
      if (b.id === ad.sigId && b.hora === ad.nuevaHora) return { ...b, hora: ad.hora };
      if (b.id === id && ad.recortado) return { ...b, hasta: ad.hasta };
      return b;
    }));
  }
  pintar();
  entradaCentro(raiz);
}

// «Las 3 de hoy» unidas a un bloque (campo "bloque"): al tachar el bloque se marcan Hecho; al destacharlo, vuelven a Pendiente
function unirTres(id, hecho) {
  const cambia = t => t.bloque === id && (hecho ? estadoDe(t) !== 'hecho' : estadoDe(t) === 'hecho');
  if (!dia.tres.some(cambia)) return;
  const nuevo = t => cambia(t) ? { ...t, estado: hecho ? 'hecho' : 'pendiente', hecho } : t;
  dia.tres = dia.tres.map(nuevo);
  cambiarDia('tres', ts => ts.map(nuevo));
}

// Enseñar un bloque en el centro sin cambiar nada (null = volver a lo de ahora)
function mirar(id, desdeTuDia = false) {
  verId = id;
  pintar();
  entradaCentro(raiz);
  if (desdeTuDia) {   // en el móvil el centro está arriba: se sube hasta él si no se ve
    const c = raiz.querySelector('.centro');
    if (c && c.getBoundingClientRect().top < 0) c.scrollIntoView({ block: 'start', behavior: sinMovimiento() ? 'auto' : 'smooth' });
  }
}

// Al tachar lo del centro: el titular se tacha con la línea cereza y sube desapareciendo; luego entra lo nuevo
function salirYPintar() {
  const fc = raiz.querySelector('.foco-centro');
  if (!fc || sinMovimiento()) { pintar(); return; }
  saliendo = true;
  fc.classList.add('tachando');
  setTimeout(() => { saliendo = false; pintar(); entradaCentro(raiz); }, 420);
}

// «Empezar lo siguiente ya»: lo siguiente empieza ahora (su hora de fin no cambia)
// y lo que acabas de terminar se acorta hasta ahora si tenía «hasta» más tarde. Se guarda en Supabase.
function adelantarSiguiente() {
  const v = vistaCentro();
  if (desp !== 0 || !['libre', 'descanso'].includes(v.tipo) || horaFija(v.sig)) return;
  const ahora = aHora(minutosAhora()), sigId = v.sig.id, actId = v.a.b.id;
  const recortado = !!(v.a.b.hasta && minutos(v.a.b.hasta) > minutos(ahora));
  // Se apunta cómo estaba, para devolverlo a su hora si desmarcas lo que acababas de completar
  localStorage.setItem(CLAVE_ULTIMO, JSON.stringify({ fecha, id: actId,
    adelanto: { sigId, hora: v.sig.hora, nuevaHora: ahora, recortado, hasta: v.a.b.hasta ?? null } }));
  localStorage.removeItem(CLAVE_DESCANSO);
  cambiarDia('bloques', bs => bs.map(b => b.id === sigId ? { ...b, hora: ahora }
    : b.id === actId && recortado ? { ...b, hasta: ahora } : b)).then(() => entradaCentro(raiz));
}

function alternarDescanso(empezar) {
  const v = vistaCentro();
  if (empezar && v.sig) localStorage.setItem(CLAVE_DESCANSO, JSON.stringify({ fecha, id: v.sig.id }));
  else localStorage.removeItem(CLAVE_DESCANSO);
  pintar();
  entradaCentro(raiz);
}

// Pausar congela la cuenta atrás y la barra del bloque; Reanudar vuelve al reloj real
function alternarPausa() {
  const a = infoAhora();
  if (!a || a.modo !== 'en') return;
  if (a.pausado) localStorage.removeItem(CLAVE_PAUSA);
  else localStorage.setItem(CLAVE_PAUSA, JSON.stringify({ fecha, id: a.b.id, restante: a.restante, p: a.p }));
  pintar();
}

function alHacerClic(e) {
  const el = e.target.closest('button[data-acc]');
  if (!el) return;
  const { acc, id } = el.dataset;
  switch (acc) {
    case 'hecho': alternarHecho(id); break;
    case 'chat-nueva': nuevaConversacion(); break;
    case 'chat-aplicar': resolverPropuesta(id, true); break;
    case 'chat-cancelar': resolverPropuesta(id, false); break;
    case 'saltar': alternarHecho(id, 'saltado'); break;
    case 'gym': window.dispatchEvent(new CustomEvent('ir-gimnasio', { detail: id || null })); break;
    case 'agua': {
      const ml = Number(el.dataset.ml), vs = vasos();
      localStorage.setItem(claveDeshacer(), JSON.stringify([...vs, ml].slice(-20)));
      cambiarAgua(ml);
      break;
    }
    case 'agua-deshacer': {
      const vs = vasos(), ml = vs.pop();
      if (!ml) break;
      localStorage.setItem(claveDeshacer(), JSON.stringify(vs));
      cambiarAgua(-Math.min(ml, agua));
      break;
    }
    case 'sueno': {
      const f = [['profundo', 'Deep'], ['ligero', 'Light'], ['rem', 'REM']].filter(([k]) => salud?.[k] != null).map(([k, n]) => `${n}: ${horasTexto(salud[k])}`);
      alert([`Sleep: ${horasTexto(salud.horas_sueno)} (${NOMBRE_SUENO[tipoDia(salud.horas_sueno)].toLowerCase()} day)`, ...f, salud.pasos != null ? `Steps: ${num(salud.pasos)}` : '', salud.pulso_reposo ? `Resting heart rate: ${salud.pulso_reposo}` : ''].filter(Boolean).join('\n'));
      break;
    }
    case 'pausar': alternarPausa(); break;
    case 'adelantar': adelantarSiguiente(); break;
    case 'descanso': alternarDescanso(true); break;
    case 'fin-descanso': alternarDescanso(false); break;
    case 'mirar': mirar(dia.bloques[Number(el.dataset.i)]?.id ?? null); break;
    case 'ver': mirar(id, true); break;
    case 'volver': mirar(null); break;
    case 'casillas-de': verCasillasDe = Number(el.dataset.v); pintar(); break;
    case 'editar-casillas': editandoCasillas = !editandoCasillas; pintar(); break;
    case 'casilla': {
      const f = hoyISO(verCasillasDe), m = { ...(marcas[f] || {}) };
      if (m[id]) delete m[id]; else { m[id] = true; recienMarcada = id; }
      marcas[f] = m;
      guardar('habitos_dia', { fecha: f, marcadas: m });
      pintar();
      break;
    }
    case 'tres': {
      // Se busca por su texto en lo último de Supabase (Claude puede haber cambiado el orden)
      const t0 = dia.tres[Number(el.dataset.i)];
      if (!t0) break;
      const estado = SIGUIENTE[estadoDe(t0)];
      cambiarDia('tres', ts => ts.map(t => t.texto === t0.texto ? { ...t, estado, hecho: estado === 'hecho' } : t));
      break;
    }
    case 'dia': {
      const d = Number(el.dataset.d);
      desp = d === 0 ? 0 : desp + d;
      verId = null;
      refrescar().then(() => entradaCentro(raiz));
      break;
    }
    case 'editar-tres': formularioTres(); break;
    case 'editar-foco': formularioFoco(); break;
    case 'nuevo-bloque': formularioBloque(null); break;
    case 'editar-bloque': formularioBloque(dia.bloques.find(b => b.id === id)); break;
    case 'desmarcar':
      if (confirm(`Unmark all blocks and meals for ${nombreDia()}?`)) { Object.keys(dia.hechos).forEach(k => ponerHecho(k, null)); verId = null; pintar(); }
      break;
    case 'guardar-plantilla': {
      const nombre = DIAS[diaSemana(fecha) - 1], plural = DIAS_PLURAL[diaSemana(fecha) - 1];
      if (!confirm(`Save this day's schedule and meals as the template for all ${plural}? It will be copied to every ${nombre} that does not have its day yet.`)) return;
      guardar('plantillas', { dia_semana: diaSemana(fecha), bloques: dia.bloques, comidas: dia.comidas });
      alert(`Saved as the template for ${plural}.`);
      break;
    }
    case 'nuevo-habito': formularioHabito(null); break;
    case 'editar-habito': formularioHabito(habitos.find(h => h.id === id)); break;
    case 'nueva-comida': formularioComida(null); break;
    case 'editar-comida': formularioComida(dia.comidas.find(c => c.id === id)); break;
    case 'ver-empresas': verEmpresas = !verEmpresas; pintar(); break;
    case 'resultado': {
      const l = llamadas.find(x => x.id === id);
      if (l.resultado === el.dataset.v) { l.resultado = null; l.fecha = null; } else { l.resultado = el.dataset.v; l.fecha = fecha; }
      guardar('llamadas', { id: l.id, empresa: l.empresa, telefono: l.telefono, resultado: l.resultado, fecha: l.fecha, orden: l.orden ?? 0 });
      pintar();
      break;
    }
    case 'nueva-empresa': formularioEmpresa(null); break;
    case 'editar-empresa': formularioEmpresa(llamadas.find(x => x.id === id)); break;
    case 'editar-guion':
      abrirFormulario({
        titulo: 'Call script',
        campos: [{ nombre: 'guion', etiqueta: 'What to say (each line is a paragraph)', tipo: 'textarea', filas: 8, valor: ajustes.guion || '' }],
        alGuardar: v => { ajustes = { ...ajustes, guion: v.guion }; guardar('ajustes', { datos: ajustes }); pintar(); },
      });
      break;
  }
}

function formularioFoco() {
  const lunes = lunesDe(fecha), d = deISO(lunes);
  abrirFormulario({
    titulo: 'Focus of the week',
    campos: [{ nombre: 'foco', etiqueta: `The most important thing for the week of Monday ${d.getDate()} ${MESES_CORTOS[d.getMonth()]}`, valor: foco }],
    alGuardar: v => { foco = v.foco; guardar('semanas', { lunes, foco: v.foco }); pintar(); },
  });
}

function formularioTres() {
  const t = i => dia.tres[i]?.texto || '';
  abrirFormulario({
    titulo: 'Top 3',
    campos: [0, 1, 2].flatMap(i => [
      { nombre: 't' + i, etiqueta: `${i + 1}. ${['First', 'Second', 'Third'][i]}`, valor: t(i) },
      { nombre: 'b' + i, etiqueta: 'Ticks itself when you tick the block (optional)', tipo: 'select', valor: dia.tres[i]?.bloque || '',
        opciones: [['', 'None'], ...dia.bloques.map(b => [b.id, `${b.hora} · ${b.titulo}`])] },
    ]),
    alGuardar: v => {
      // Si una no cambia de texto, conserva su estado (y los demás campos, como su bloque)
      cambiarDia('tres', ts => [0, 1, 2].map(i => {
        const txt = v['t' + i];
        if (!txt) return null;
        const bloque = v['b' + i] || null;
        const antes = ts.find(x => x.texto === txt);
        const t = antes ? { ...antes } : { texto: txt, estado: 'pendiente', hecho: false };
        if (bloque) t.bloque = bloque; else delete t.bloque;
        return t;
      }).filter(Boolean));
    },
  });
}

function formularioBloque(b) {
  abrirFormulario({
    titulo: b ? 'Edit block' : 'New block',
    campos: [
      { nombre: 'hora', etiqueta: 'Time', tipo: 'time', valor: b?.hora || '', obligatorio: true },
      { nombre: 'hasta', etiqueta: 'Until (optional)', tipo: 'time', valor: b?.hasta || '' },
      { nombre: 'tipo', etiqueta: 'Type', tipo: 'select', opciones: TIPOS, valor: b?.tipo || 'tu' },
      { nombre: 'titulo', etiqueta: 'What', valor: b?.titulo || '', obligatorio: true },
      { nombre: 'detalles', etiqueta: 'Details (one per line)', tipo: 'lineas', valor: b?.detalles || [], filas: 5 },
      { nombre: 'motivo', etiqueta: 'Why it matters (optional)', valor: b?.motivo || '' },
    ],
    alGuardar: v => {
      const cambios = { hora: v.hora, hasta: v.hasta || null, tipo: v.tipo, titulo: v.titulo, detalles: v.detalles, motivo: v.motivo || null };
      // Editar: se cambian solo los campos del formulario y se conserva lo demás (p. ej. campos que añada Claude)
      cambiarDia('bloques', bs => b ? bs.map(x => x.id === b.id ? { ...x, ...cambios } : x) : [...bs, { id: nuevoId('b'), ...cambios }]);
    },
    alBorrar: b ? () => {
      if (dia.hechos[b.id]) ponerHecho(b.id, null);
      cambiarDia('bloques', bs => bs.filter(x => x.id !== b.id));
    } : null,
  });
}

function formularioHabito(h) {
  abrirFormulario({
    titulo: h ? 'Edit checkbox' : 'New checkbox',
    campos: [
      { nombre: 'nombre', etiqueta: 'Name', valor: h?.nombre || '', obligatorio: true, ayuda: 'You can write {horas} and it is replaced with this month\'s phone limit.' },
      { nombre: 'orden', etiqueta: 'Position (1 = first)', tipo: 'number', valor: h ? h.orden : habitos.length + 1 },
    ],
    alGuardar: v => {
      const fila = { id: h?.id || nuevoId('h'), nombre: v.nombre, orden: v.orden ?? habitos.length + 1, activo: true };
      habitos = h ? habitos.map(x => x.id === h.id ? fila : x) : [...habitos, fila];
      habitos.sort((a, b) => a.orden - b.orden);
      guardar('habitos', fila);
      pintar();
    },
    // No se borra de verdad: se desactiva, para que el historial de días pasados siga cuadrando
    alBorrar: h ? () => { habitos = habitos.filter(x => x.id !== h.id); guardar('habitos', { ...h, activo: false }); pintar(); } : null,
  });
}

function formularioComida(c) {
  abrirFormulario({
    titulo: c ? 'Edit meal' : 'New meal',
    campos: [
      { nombre: 'hora', etiqueta: 'Time (or "When I get back"…)', valor: c?.hora || '', obligatorio: true },
      { nombre: 'titulo', etiqueta: 'Name', valor: c?.titulo || '', obligatorio: true },
      { nombre: 'texto', etiqueta: 'What you eat', tipo: 'textarea', valor: c?.texto || '', filas: 3 },
      { nombre: 'kcal', etiqueta: 'Kilocalories (approx.)', tipo: 'number', valor: c?.kcal ?? '' },
      { nombre: 'proteina', etiqueta: 'Grams of protein (approx.)', tipo: 'number', valor: c?.proteina ?? '' },
    ],
    alGuardar: v => {
      const cambios = { hora: v.hora, titulo: v.titulo, texto: v.texto, kcal: v.kcal, proteina: v.proteina };
      cambiarDia('comidas', cs => c ? cs.map(x => x.id === c.id ? { ...x, ...cambios } : x) : [...cs, { id: nuevoId('c'), ...cambios }]);
    },
    alBorrar: c ? () => {
      if (dia.hechos[c.id]) ponerHecho(c.id, null);
      cambiarDia('comidas', cs => cs.filter(x => x.id !== c.id));
    } : null,
  });
}

function formularioEmpresa(l) {
  abrirFormulario({
    titulo: l ? 'Edit company' : 'New company',
    campos: [
      { nombre: 'empresa', etiqueta: 'Company', valor: l?.empresa || '', obligatorio: true },
      { nombre: 'telefono', etiqueta: 'Phone', tipo: 'tel', valor: l?.telefono || '' },
    ],
    alGuardar: v => {
      const fila = { id: l?.id || nuevoId('e'), empresa: v.empresa, telefono: v.telefono, resultado: l?.resultado ?? null, fecha: l?.fecha ?? null, orden: l?.orden ?? llamadas.length + 1 };
      llamadas = l ? llamadas.map(x => x.id === l.id ? fila : x) : [...llamadas, fila];
      guardar('llamadas', fila);
      pintar();
    },
    alBorrar: l ? () => { llamadas = llamadas.filter(x => x.id !== l.id); borrar('llamadas', { id: l.id }); pintar(); } : null,
  });
}
