// Pestaña «Plan»: el plan de comidas (tabla plan_secciones) y el de entreno (tabla rutinas) para consultarlos.
// Ningún dato personal aquí: todo sale de Supabase (lo rellena Claude desde el chat).
import { leer, guardar, borrar } from './datos.js';
import { hoyISO } from './fechas.js';
import { esc, nuevoId, abrirFormulario, cabeceraGrande, ICONO_EDITAR } from './ui.js';
import { planes, sinTildes } from './resumen.js';
import { entrada, ajustarTitulo } from './movimiento.js';
import { pintarCalGym, recargarCalGym } from './calgym.js';

const CLAVE_VISTA = 'app:plan-vista';   // qué vista se vio la última vez (solo en este dispositivo)
let raiz = null, secciones = [], rutinas = [], hoyToca = null;
let vista = localStorage.getItem(CLAVE_VISTA) || 'comidas';

export async function montar(el) {
  raiz = el;
  raiz.addEventListener('click', alHacerClic);
  addEventListener('resize', () => { if (!raiz.hidden) ajustarTitulo(raiz); });
  await refrescar();
  entrada(raiz);
}

export async function refrescar() {
  if (!raiz) return;
  const hoy = hoyISO();
  recargarCalGym();
  const [secs, rts, p] = await Promise.all([leer('plan_secciones', { orden: 'orden' }), leer('rutinas', { orden: 'orden' }), planes(hoy, hoy)]);
  secciones = secs;
  rutinas = rts.map(r => ({ ...r, ejercicios: Array.isArray(r.ejercicios) ? r.ejercicios : [] }));
  // «Hoy toca»: la rutina cuyo nombre sale en algún bloque de hoy
  const titulos = (p[hoy]?.bloques || []).map(b => sinTildes(b.titulo));
  hoyToca = rutinas.find(r => sinTildes(r.nombre) && titulos.some(t => t.includes(sinTildes(r.nombre))))?.id ?? null;
  pintar();
}

// Texto con saltos de línea: las líneas que empiezan por «- » o «· » son una lista
function texto(c) {
  const lineas = String(c || '').split('\n');
  let html = '', lista = [];
  const cerrar = () => { if (lista.length) { html += `<ul>${lista.map(l => `<li>${esc(l)}</li>`).join('')}</ul>`; lista = []; } };
  for (const l of lineas) {
    const m = l.match(/^\s*[-·•]\s+(.*)$/);
    if (m) { lista.push(m[1]); continue; }
    cerrar();
    if (l.trim()) html += `<p>${esc(l.trim())}</p>`;
  }
  cerrar();
  return html;
}

// ---------- Pintar ----------
function pintar() {
  raiz.classList.remove('entrando');
  const dieta = secciones.filter(s => s.tipo !== 'entreno'), notasEntreno = secciones.filter(s => s.tipo === 'entreno');
  const r = rutinas.find(x => x.id === hoyToca);
  const derecha = `<div class="seg" role="group" aria-label="Qué ver">
      <button type="button" data-acc="vista" data-v="comidas" aria-pressed="${vista === 'comidas'}">Comidas</button>
      <button type="button" data-acc="vista" data-v="entreno" aria-pressed="${vista === 'entreno'}">Entreno</button>
    </div>`;
  raiz.innerHTML = `<div class="pagina">
    ${cabeceraGrande('Plan', r ? `hoy toca ${esc(r.nombre)}` : `${dieta.length} ${dieta.length === 1 ? 'sección' : 'secciones'} de comidas · ${rutinas.length} ${rutinas.length === 1 ? 'rutina' : 'rutinas'}`, derecha)}
    ${vista === 'comidas' ? vistaComidas(dieta) : vistaEntreno(notasEntreno)}
  </div>`;
  pintarCalGym(raiz.querySelector('[data-calgym]'));
  ajustarTitulo(raiz);
}

function tarjetaSeccion(s) {
  return `<section class="tarjeta ap plan-sec">
    <div class="tarjeta-cab"><h2>${esc(s.titulo)}</h2><button type="button" class="editar" data-acc="editar-sec" data-id="${esc(s.id)}" aria-label="Editar ${esc(s.titulo)}">${ICONO_EDITAR}</button></div>
    <div class="texto-plan">${texto(s.contenido)}</div>
  </section>`;
}

function vistaComidas(dieta) {
  return `<div class="rejilla-areas">
    ${dieta.length ? dieta.map(tarjetaSeccion).join('') : '<section class="tarjeta ap"><p class="vacio">Aún no hay plan de comidas. Pídele a Claude que lo pase a Supabase o añade una sección.</p></section>'}
  </div>
  <div class="acciones"><button type="button" class="boton peq" data-acc="nueva-sec" data-tipo="dieta">Añadir sección de comidas</button></div>`;
}

function vistaEntreno(notas) {
  return `<section class="tarjeta ap cal-gym" data-calgym aria-label="Calendario del gimnasio"></section>
  <div class="rejilla-areas">
    ${rutinas.map(r => `<section class="tarjeta ap rutina${r.id === hoyToca ? ' hoy-toca' : ''}">
      <div class="tarjeta-cab"><h2>${esc(r.nombre)}</h2><span class="fila-der">${r.id === hoyToca ? '<span class="tipo-pill t-examen">Hoy toca</span>' : ''}<button type="button" class="editar" data-acc="editar-rutina" data-id="${esc(r.id)}" aria-label="Editar ${esc(r.nombre)}">${ICONO_EDITAR}</button></span></div>
      ${r.notas ? `<p class="etiqueta">${esc(r.notas)}</p>` : ''}
      ${r.ejercicios.length ? `<ol class="ejercicios">${r.ejercicios.map(e => `<li>
          <span class="ej-n">${esc(e.nombre)}</span>
          <span class="ej-s">${esc([e.series && e.reps ? `${e.series} × ${e.reps}` : e.series || e.reps || '', e.descanso].filter(Boolean).join(' · '))}</span>
          ${e.notas ? `<span class="ej-notas">${esc(e.notas)}</span>` : ''}
        </li>`).join('')}</ol>` : '<p class="vacio">Sin ejercicios.</p>'}
      <div class="acciones"><button type="button" class="boton peq${r.id === hoyToca ? ' principal-b' : ''}" data-acc="gym" data-id="${esc(r.id)}">Empezar ${esc(r.nombre)}</button></div>
    </section>`).join('') || '<section class="tarjeta ap"><p class="vacio">Aún no hay rutinas. Pídele a Claude que pase tu rutina a Supabase o añade una.</p></section>'}
    ${notas.map(tarjetaSeccion).join('')}
  </div>
  <div class="acciones"><button type="button" class="boton peq" data-acc="nueva-rutina">Añadir rutina</button>
    <button type="button" class="enlace" data-acc="nueva-sec" data-tipo="entreno">Añadir notas de entreno</button></div>`;
}

// ---------- Acciones ----------
function alHacerClic(e) {
  const el = e.target.closest('button[data-acc]');
  if (!el) return;
  const { acc, id } = el.dataset;
  if (acc === 'vista') { vista = el.dataset.v; localStorage.setItem(CLAVE_VISTA, vista); pintar(); }
  else if (acc === 'nueva-sec') formSeccion(null, el.dataset.tipo);
  else if (acc === 'editar-sec') formSeccion(secciones.find(s => s.id === id));
  else if (acc === 'gym') window.dispatchEvent(new CustomEvent('ir-gimnasio', { detail: id }));
  else if (acc === 'nueva-rutina') formRutina(null);
  else if (acc === 'editar-rutina') formRutina(rutinas.find(r => r.id === id));
}

function formSeccion(s, tipo = 'dieta') {
  abrirFormulario({
    titulo: s ? 'Editar sección' : 'Nueva sección',
    campos: [
      { nombre: 'titulo', etiqueta: 'Título', valor: s?.titulo || '', obligatorio: true },
      { nombre: 'contenido', etiqueta: 'Contenido (las líneas que empiezan por «- » salen como lista)', tipo: 'textarea', filas: 10, valor: s?.contenido || '' },
    ],
    alGuardar: v => {
      const fila = { id: s?.id || nuevoId('sec'), tipo: s?.tipo || tipo, titulo: v.titulo, contenido: v.contenido, orden: s?.orden ?? secciones.length + 1 };
      secciones = s ? secciones.map(x => x.id === s.id ? fila : x) : [...secciones, fila];
      guardar('plan_secciones', fila);
      pintar();
    },
    alBorrar: s ? () => { secciones = secciones.filter(x => x.id !== s.id); borrar('plan_secciones', { id: s.id }); pintar(); } : null,
  });
}

// Ejercicios en el formulario: uno por línea, «Nombre · 4 × 8-10 · 2 min · nota»
const aLinea = e => [e.nombre, e.series && e.reps ? `${e.series} × ${e.reps}` : (e.series || e.reps || ''), e.descanso || '', e.notas || ''].join(' · ').replace(/( · )+$/, '');
function deLinea(l) {
  const [nombre, sr = '', descanso = '', ...resto] = l.split(/\s*[·|]\s*/);
  const m = sr.match(/^(\d+)\s*[x×]\s*(.+)$/i);
  return { nombre, series: m ? Number(m[1]) : null, reps: m ? m[2] : sr || null, descanso: descanso || null, notas: resto.join(' · ') || null };
}

function formRutina(r) {
  abrirFormulario({
    titulo: r ? 'Editar rutina' : 'Nueva rutina',
    campos: [
      { nombre: 'nombre', etiqueta: 'Nombre', valor: r?.nombre || '', obligatorio: true },
      { nombre: 'notas', etiqueta: 'Notas (opcional)', valor: r?.notas || '' },
      { nombre: 'ejercicios', etiqueta: 'Ejercicios, uno por línea: Nombre · 4 × 8-10 · 2 min · nota', tipo: 'lineas', filas: 10, valor: (r?.ejercicios || []).map(aLinea) },
    ],
    alGuardar: v => {
      const fila = { id: r?.id || nuevoId('rut'), nombre: v.nombre, notas: v.notas || '', ejercicios: v.ejercicios.map(deLinea), orden: r?.orden ?? rutinas.length + 1 };
      rutinas = r ? rutinas.map(x => x.id === r.id ? fila : x) : [...rutinas, fila];
      guardar('rutinas', fila);
      pintar();
    },
    alBorrar: r ? () => { rutinas = rutinas.filter(x => x.id !== r.id); borrar('rutinas', { id: r.id }); pintar(); } : null,
  });
}
