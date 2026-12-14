// Pestaña «Calendario»: vista del mes con los eventos (tabla eventos), lo del día elegido
// y las próximas dos semanas con cuenta atrás en los exámenes. Ningún dato personal aquí.
import { leer, guardar, borrar } from './datos.js';
import { hoyISO, sumarDias, diaSemana, lunesDe, deISO, aISO, MESES, MESES_CORTOS, DIAS } from './fechas.js';
import { esc, nuevoId, abrirFormulario } from './ui.js';
import { entrada, ajustarTitulo } from './movimiento.js';

const TIPOS = [['examen', 'Examen'], ['entrega', 'Entrega'], ['cita', 'Cita'], ['otro', 'Otro'], ['cancelado', 'Cancelado']];
const NOMBRE_TIPO = Object.fromEntries(TIPOS);
const INICIALES = ['L', 'M', 'X', 'J', 'V', 'S', 'D'];
const DIAS_CORTOS = ['lun', 'mar', 'mié', 'jue', 'vie', 'sáb', 'dom'];
const ICONO_EDITAR = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z"/></svg>';
const flecha = d => `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${d}"/></svg>`;

let raiz = null, eventos = [], hoy = null, elegido = null, mes = null;   // mes: «2026-12»

export async function montar(el) {
  raiz = el;
  raiz.addEventListener('click', alHacerClic);
  addEventListener('resize', () => { if (!raiz.hidden) ajustarTitulo(raiz); });
  await refrescar();
  entrada(raiz);
}

export async function refrescar() {
  if (!raiz) return;
  const nuevoHoy = hoyISO();
  if (nuevoHoy !== hoy) { hoy = nuevoHoy; elegido ??= hoy; mes ??= hoy.slice(0, 7); }
  const filas = await leer('eventos', { orden: 'fecha' });
  eventos = filas.map(normalizar).sort(porFechaYHora);
  pintar();
}

// La columna «hora» es de tipo time: llega como «08:35:00» y se muestra «08:35»
const corta = h => h ? String(h).slice(0, 5) : null;
const normalizar = e => ({ ...e, hora: corta(e.hora), hasta: corta(e.hasta), notas: e.notas || '', tipo: NOMBRE_TIPO[e.tipo] ? e.tipo : 'otro' });
const porFechaYHora = (a, b) => a.fecha < b.fecha ? -1 : a.fecha > b.fecha ? 1 : (a.hora || '') < (b.hora || '') ? -1 : (a.hora || '') > (b.hora || '') ? 1 : 0;
const delDia = f => eventos.filter(e => e.fecha === f);
const diasHasta = f => Math.round((deISO(f) - deISO(hoy)) / 86400000);
const mayus = s => s.charAt(0).toUpperCase() + s.slice(1);
function faltan(f) {
  const n = diasHasta(f);
  return n === 0 ? 'es hoy' : n === 1 ? 'falta 1 día' : `faltan ${n} días`;
}
const rango = e => e.hora ? e.hora + (e.hasta ? '–' + e.hasta : '') : 'todo el día';

// ---------- Pintar ----------
function pintar() {
  raiz.classList.remove('entrando');   // repintar tras tocar algo nunca repite la entrada
  const [a, m] = mes.split('-').map(Number);
  raiz.innerHTML = `<div class="calendario">
    ${cabecera(a, m)}
    <div class="cal-rejilla">
      <div class="cal-izq">${tarjetaMes(a, m)}${tarjetaDia()}</div>
      ${tarjetaProximas()}
    </div>
  </div>`;
  ajustarTitulo(raiz);
}

function cabecera(a, m) {
  const enMes = eventos.filter(e => e.fecha.startsWith(mes) && e.tipo !== 'cancelado').length;
  const examen = eventos.find(e => e.tipo === 'examen' && e.fecha >= hoy);
  const nombre = mayus(MESES[m - 1]);
  const letras = Array.from(nombre).map((c, i) => `<span class="letra" style="--l:${i}">${esc(c)}</span>`).join('');
  return `<header class="cal-cab ap">
    <p class="estado-ahora"><span class="punto" aria-hidden="true"></span>
      <span>${enMes} ${enMes === 1 ? 'evento' : 'eventos'} este mes${examen ? ` · próximo examen: ${faltan(examen.fecha)}` : ''}</span></p>
    <div class="cal-cab-fila">
      <div class="cal-titulo">
        <h1 class="titulo-ahora" aria-label="${esc(nombre)} de ${a}"><span aria-hidden="true">${letras}<span class="letra punto-final" style="--l:${nombre.length}">.</span></span></h1>
        <span class="linea" aria-hidden="true"></span>
      </div>
      <div class="mes-nav">
        <button type="button" class="flecha" data-acc="mes" data-d="-1" aria-label="Mes anterior">${flecha('M15 18l-6-6 6-6')}</button>
        <span class="anio">${a}</span>
        <button type="button" class="flecha" data-acc="mes" data-d="1" aria-label="Mes siguiente">${flecha('M9 18l6-6-6-6')}</button>
        <button type="button" class="boton peq" data-acc="ir-hoy">Hoy</button>
        <button type="button" class="boton peq principal-b" data-acc="nuevo">Añadir evento</button>
      </div>
    </div>
  </header>`;
}

function tarjetaMes(a, m) {
  const ini = lunesDe(`${mes}-01`), fin = sumarDias(lunesDe(aISO(new Date(a, m, 0))), 6);
  let celdas = '';
  for (let f = ini; f <= fin; f = sumarDias(f, 1)) {
    const evs = delDia(f), d = deISO(f).getDate(), fuera = !f.startsWith(mes);
    const etiqueta = `${d} de ${MESES[deISO(f).getMonth()]}: ${evs.length ? evs.map(e => `${NOMBRE_TIPO[e.tipo].toLowerCase()} ${e.titulo}`).join(', ') : 'sin eventos'}`;
    celdas += `<button type="button" class="dia-c${fuera ? ' fuera' : ''}${f === hoy ? ' es-hoy' : ''}" data-acc="dia" data-f="${f}" aria-pressed="${f === elegido}" aria-label="${esc(etiqueta)}">
      <span class="dia-n">${d}</span>
      <span class="chips" aria-hidden="true">${evs.slice(0, 3).map(e => `<span class="chip t-${e.tipo}">${esc(e.titulo)}</span>`).join('')}${evs.length > 3 ? `<span class="mas">+${evs.length - 3} más</span>` : ''}</span>
      <span class="puntos" aria-hidden="true">${evs.slice(0, 4).map(e => `<i class="t-${e.tipo}"></i>`).join('')}</span>
    </button>`;
  }
  return `<section class="tarjeta ap tarjeta-mes" aria-label="Mes">
    <div class="semana-h" aria-hidden="true">${INICIALES.map(l => `<span>${l}</span>`).join('')}</div>
    <div class="mes-grid">${celdas}</div>
    <div class="leyenda"><span><i class="t-examen"></i>Examen</span><span><i class="t-entrega"></i>Entrega</span><span><i class="t-cita"></i>Cita u otro</span><span class="tachado"><i class="t-cancelado"></i>Cancelado</span></div>
  </section>`;
}

function tarjetaDia() {
  const evs = delDia(elegido), d = deISO(elegido), n = diasHasta(elegido);
  const cuando = n === 0 ? 'hoy' : n === 1 ? 'mañana' : n === -1 ? 'ayer' : n > 0 ? `dentro de ${n} días` : `hace ${-n} días`;
  return `<section class="tarjeta ap tarjeta-dia" aria-live="polite">
    <div class="tarjeta-cab"><h2>${mayus(DIAS[diaSemana(elegido) - 1])} ${d.getDate()} de ${MESES[d.getMonth()]}</h2><span class="etiqueta">${cuando}</span></div>
    ${evs.length ? `<ol class="eventos">${evs.map(e => `<li class="ev t-${e.tipo}">
        <span class="ev-hora">${esc(rango(e))}</span>
        <div class="ev-cuerpo">
          <p class="ev-t">${esc(e.titulo)}</p>
          <span class="tipo-pill t-${e.tipo}">${NOMBRE_TIPO[e.tipo]}${e.tipo === 'examen' && n >= 0 ? ' · ' + faltan(elegido) : ''}</span>
          ${e.notas ? `<p class="ev-notas">${esc(e.notas)}</p>` : ''}
        </div>
        <button type="button" class="editar" data-acc="editar" data-id="${esc(e.id)}" aria-label="Editar ${esc(e.titulo)}">${ICONO_EDITAR}</button>
      </li>`).join('')}</ol>` : '<p class="vacio">Nada este día.</p>'}
    <div class="acciones"><button type="button" class="boton peq" data-acc="nuevo">Añadir evento este día</button></div>
  </section>`;
}

function tarjetaProximas() {
  const lim = sumarDias(hoy, 13);
  const evs = eventos.filter(e => e.fecha >= hoy && e.fecha <= lim);
  return `<section class="tarjeta ap tarjeta-prox" aria-label="Próximas dos semanas">
    <div class="tarjeta-cab"><h2>Próximas dos semanas</h2><span class="etiqueta">${evs.length} ${evs.length === 1 ? 'evento' : 'eventos'}</span></div>
    ${evs.length ? `<ol class="proximas">${evs.map(e => {
      const d = deISO(e.fecha);
      return `<li><button type="button" class="prox t-${e.tipo}" data-acc="dia" data-f="${e.fecha}" data-ir="1">
        <span class="prox-f"><b>${d.getDate()}</b><span>${DIAS_CORTOS[diaSemana(e.fecha) - 1]}</span></span>
        <span class="prox-c"><span class="prox-t">${esc(e.titulo)}</span><span class="etiqueta">${esc(rango(e))} · ${NOMBRE_TIPO[e.tipo].toLowerCase()}${e.fecha.slice(0, 7) !== hoy.slice(0, 7) ? ' · ' + MESES_CORTOS[d.getMonth()] : ''}</span></span>
        ${e.tipo === 'examen' ? `<span class="faltan">${faltan(e.fecha)}</span>` : ''}
      </button></li>`;
    }).join('')}</ol>` : '<p class="vacio">Nada en las próximas dos semanas.</p>'}
  </section>`;
}

// ---------- Acciones ----------
function irAMes(nuevo) {
  mes = nuevo;
  elegido = hoy.startsWith(mes) ? hoy : `${mes}-01`;
  pintar();
}

function alHacerClic(e) {
  const el = e.target.closest('button[data-acc]');
  if (!el) return;
  const { acc } = el.dataset;
  if (acc === 'mes') {
    const [a, m] = mes.split('-').map(Number), d = new Date(a, m - 1 + Number(el.dataset.d), 1);
    irAMes(aISO(d).slice(0, 7));
  } else if (acc === 'ir-hoy') irAMes(hoy.slice(0, 7));
  else if (acc === 'dia') {
    elegido = el.dataset.f;
    mes = elegido.slice(0, 7);
    pintar();
    if (el.dataset.ir) raiz.querySelector('.tarjeta-dia')?.scrollIntoView({ block: 'nearest' });
  } else if (acc === 'nuevo') formulario(null);
  else if (acc === 'editar') formulario(eventos.find(x => x.id === el.dataset.id));
}

function formulario(ev) {
  abrirFormulario({
    titulo: ev ? 'Editar evento' : 'Nuevo evento',
    campos: [
      { nombre: 'titulo', etiqueta: 'Qué', valor: ev?.titulo || '', obligatorio: true },
      { nombre: 'fecha', etiqueta: 'Día', tipo: 'date', valor: ev?.fecha || elegido, obligatorio: true },
      { nombre: 'tipo', etiqueta: 'Tipo', tipo: 'select', opciones: TIPOS, valor: ev?.tipo || 'otro' },
      { nombre: 'hora', etiqueta: 'Hora (opcional)', tipo: 'time', valor: ev?.hora || '' },
      { nombre: 'hasta', etiqueta: 'Hasta (opcional)', tipo: 'time', valor: ev?.hasta || '' },
      { nombre: 'notas', etiqueta: 'Notas (opcional)', tipo: 'textarea', filas: 3, valor: ev?.notas || '' },
    ],
    alGuardar: v => {
      const fila = { id: ev?.id || nuevoId('ev'), fecha: v.fecha, hora: v.hora || null, hasta: v.hora && v.hasta ? v.hasta : null, titulo: v.titulo, tipo: v.tipo, notas: v.notas || '' };
      eventos = (ev ? eventos.map(x => x.id === ev.id ? fila : x) : [...eventos, fila]).sort(porFechaYHora);
      guardar('eventos', fila);
      elegido = fila.fecha;
      mes = fila.fecha.slice(0, 7);
      pintar();
    },
    alBorrar: ev ? () => {
      eventos = eventos.filter(x => x.id !== ev.id);
      borrar('eventos', { id: ev.id });
      pintar();
    } : null,
  });
}
