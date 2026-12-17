// Pestaña «Semana»: el foco, los objetivos de la semana (tabla objetivos, área «semana», con fecha_limite
// dentro de la semana) para tacharlos, y los 7 días con lo importante de cada uno. Ningún dato personal aquí.
import { leer, guardar, actualizar, borrar } from './datos.js';
import { hoyISO, sumarDias, diaSemana, lunesDe, deISO, MESES, MESES_CORTOS, DIAS } from './fechas.js';
import { esc, nuevoId, num, abrirFormulario, cabeceraGrande, irADia, ICONO_EDITAR, CHECK, flechaSVG, FLECHA_IZQ, FLECHA_DER } from './ui.js';
import { planes, loImportante } from './resumen.js';
import { entrada, ajustarTitulo } from './movimiento.js';

const NOMBRE_EVENTO = { examen: 'Examen', entrega: 'Entrega', cita: 'Cita', otro: 'Evento' };
let raiz = null, hoy = null, lunes = null, plan = {}, eventos = [], objetivos = [], foco = '', importantes = [];

export async function montar(el) {
  raiz = el;
  raiz.addEventListener('click', alHacerClic);
  addEventListener('resize', () => { if (!raiz.hidden) ajustarTitulo(raiz); });
  await refrescar();
  entrada(raiz);
}

export async function refrescar() {
  if (!raiz) return;
  if (hoyISO() !== hoy) { hoy = hoyISO(); lunes = lunesDe(hoy); }
  const dom = sumarDias(lunes, 6), pedido = lunes;
  const [p, evs, objs, sem, aj] = await Promise.all([
    planes(lunes, dom),
    leer('eventos', { filtro: q => q.gte('fecha', lunes).lte('fecha', dom), cache: `eventos:${lunes}` }),
    leer('objetivos', { filtro: q => q.eq('area', 'semana'), cache: 'objetivos:semana' }),
    leer('semanas', { filtro: q => q.eq('lunes', lunes), cache: 'semana:' + lunes }),
    leer('ajustes'),
  ]);
  if (pedido !== lunes) return;
  plan = p;
  eventos = evs.filter(e => e.tipo !== 'cancelado');
  objetivos = objs.filter(o => o.fecha_limite && o.fecha_limite >= lunes && o.fecha_limite <= dom)
    .sort((a, b) => (a.orden ?? 0) - (b.orden ?? 0));
  foco = sem.find(s => s.lunes === lunes)?.foco ?? '';
  importantes = aj[0]?.datos?.importantes || [];
  pintar();
}

// ---------- Cálculos ----------
// Casilla: hecha si tiene fecha. Contador: si llega a la meta (sin meta, con que haya al menos una vez)
const hecho = o => o.tipo === 'casilla' ? Boolean(o.hecho_el) : o.meta ? Number(o.cuenta) >= Number(o.meta) : Number(o.cuenta) > 0;
const mayus = s => s.charAt(0).toUpperCase() + s.slice(1);
function rangoTexto() {
  const a = deISO(lunes), b = deISO(sumarDias(lunes, 6));
  return a.getMonth() === b.getMonth() ? `del ${a.getDate()} al ${b.getDate()} de ${MESES[b.getMonth()]}`
    : `del ${a.getDate()} de ${MESES_CORTOS[a.getMonth()]} al ${b.getDate()} de ${MESES_CORTOS[b.getMonth()]}`;
}

// ---------- Pintar ----------
function pintar() {
  raiz.classList.remove('entrando');
  const n = objetivos.filter(hecho).length;
  const esta = lunes === lunesDe(hoy);
  const derecha = `<button type="button" class="flecha" data-acc="semana" data-d="-7" aria-label="Semana anterior">${flechaSVG(FLECHA_IZQ)}</button>
    <button type="button" class="flecha" data-acc="semana" data-d="7" aria-label="Semana siguiente">${flechaSVG(FLECHA_DER)}</button>
    ${esta ? '' : '<button type="button" class="boton peq" data-acc="semana" data-d="0">Esta semana</button>'}`;
  raiz.innerHTML = `<div class="pagina">
    ${cabeceraGrande('Semana', `${esc(rangoTexto())}${objetivos.length ? ` · ${n} de ${objetivos.length} objetivos` : ''}`, derecha)}
    <div class="rejilla-2">
      <div class="col">${tarjetaFoco()}${tarjetaObjetivos()}</div>
      ${tarjetaDias()}
    </div>
  </div>`;
  ajustarTitulo(raiz);
}

function tarjetaFoco() {
  return `<section class="tarjeta ap">
    <button type="button" class="foco-semana${foco ? '' : ' vacio'}" data-acc="foco"><span class="etiqueta">Foco de la semana</span><span class="foco-t">${foco ? esc(foco) : 'Toca para escribirlo'}</span></button>
  </section>`;
}

function filaObjetivo(o) {
  const h = hecho(o);
  const contador = o.tipo === 'contador';
  const cuenta = `${num(o.cuenta)}${o.meta ? ' de ' + num(o.meta) : ''}${o.unidad ? ' ' + esc(o.unidad) : ''}`;
  return `<li class="obj${h ? ' hecho' : ''}">
    ${contador
      ? `<span class="obj-cont"><button type="button" class="mini" data-acc="contar" data-id="${esc(o.id)}" data-d="-1" aria-label="Quitar uno">−</button><b>${cuenta}</b><button type="button" class="mini" data-acc="contar" data-id="${esc(o.id)}" data-d="1" aria-label="Sumar uno">+</button></span>`
      : `<button type="button" class="bl-check" data-acc="tachar" data-id="${esc(o.id)}" aria-pressed="${h}" aria-label="${h ? 'Desmarcar' : 'Marcar como hecho'}: ${esc(o.texto)}"><span class="bl-c">${CHECK}</span></button>`}
    <span class="obj-t">${esc(o.texto)}</span>
    <button type="button" class="editar" data-acc="editar" data-id="${esc(o.id)}" aria-label="Editar ${esc(o.texto)}">${ICONO_EDITAR}</button>
  </li>`;
}

function tarjetaObjetivos() {
  const n = objetivos.filter(hecho).length;
  return `<section class="tarjeta ap">
    <div class="tarjeta-cab"><h2>Objetivos de la semana</h2>${objetivos.length ? `<span class="etiqueta">${n} de ${objetivos.length}</span>` : ''}</div>
    ${objetivos.length ? `<div class="barra" aria-hidden="true"><i style="--p:${(n / objetivos.length).toFixed(3)}"></i></div>
      <ol class="objs">${objetivos.map(filaObjetivo).join('')}</ol>` : '<p class="vacio">Aún no hay objetivos para esta semana.</p>'}
    <div class="acciones"><button type="button" class="boton peq" data-acc="nuevo">Añadir objetivo</button></div>
  </section>`;
}

function tarjetaDias() {
  const dias = Array.from({ length: 7 }, (_, i) => sumarDias(lunes, i));
  return `<section class="tarjeta ap" aria-label="Los 7 días">
    <div class="tarjeta-cab"><h2>Los 7 días</h2><span class="etiqueta">toca un día para abrirlo</span></div>
    <ol class="sem-dias">${dias.map(f => {
      const p = plan[f], d = deISO(f), evs = eventos.filter(e => e.fecha === f);
      const pasado = f < hoy, bs = p ? (p.existe || !pasado ? p.bloques : []) : [];
      const imp = loImportante(bs, { extra: importantes });
      const hechos = bs.filter(b => p.hechos[b.id] === true).length, cuenta = bs.filter(b => p.hechos[b.id] !== 'saltado').length;
      return `<li><button type="button" class="sem-dia${f === hoy ? ' es-hoy' : ''}${pasado ? ' pasado' : ''}" data-acc="ir-dia" data-f="${f}">
        <span class="sem-f"><b>${d.getDate()}</b><span>${mayus(DIAS[diaSemana(f) - 1]).slice(0, 3)}</span></span>
        <span class="sem-c">
          ${evs.map(e => `<span class="sem-l"><span class="tipo-pill t-${esc(e.tipo)}${e.hecho ? ' hecho' : ''}">${NOMBRE_EVENTO[e.tipo] || 'Evento'}</span> ${esc(e.titulo)}</span>`).join('')}
          ${imp.map(b => `<span class="sem-l${p.hechos[b.id] === true ? ' hecho' : p.hechos[b.id] === 'saltado' ? ' saltado' : ''}"><span class="bl-h">${esc(b.hora)}</span>${esc(b.titulo)}</span>`).join('')}
          ${!imp.length && !evs.length ? '<span class="sem-l tenue">Nada importante</span>' : ''}
          ${p && !p.existe && !pasado && bs.length ? '<span class="etiqueta">según la plantilla</span>' : ''}
        </span>
        ${p?.existe && cuenta && f <= hoy ? `<span class="sem-n">${hechos}/${cuenta}</span>` : ''}
      </button></li>`;
    }).join('')}</ol>
  </section>`;
}

// ---------- Acciones ----------
function alHacerClic(e) {
  const el = e.target.closest('button[data-acc]');
  if (!el) return;
  const { acc, id } = el.dataset, o = objetivos.find(x => x.id === id);
  switch (acc) {
    case 'semana': {
      const d = Number(el.dataset.d);
      lunes = d === 0 ? lunesDe(hoy) : sumarDias(lunes, d);
      refrescar();
      break;
    }
    case 'ir-dia': irADia(el.dataset.f); break;
    case 'tachar':
      o.hecho_el = o.hecho_el ? null : hoy;
      actualizar('objetivos', { id: o.id, hecho_el: o.hecho_el });
      pintar();
      break;
    case 'contar': {
      o.cuenta = Math.max(0, Number(o.cuenta || 0) + Number(el.dataset.d) * Number(o.paso || 1));
      const fin = o.meta && o.cuenta >= Number(o.meta);
      o.hecho_el = fin ? (o.hecho_el || hoy) : null;
      actualizar('objetivos', { id: o.id, cuenta: o.cuenta, hecho_el: o.hecho_el });
      pintar();
      break;
    }
    case 'foco':
      abrirFormulario({
        titulo: 'Foco de la semana',
        campos: [{ nombre: 'foco', etiqueta: `Lo más importante de la semana ${rangoTexto()}`, valor: foco }],
        alGuardar: v => { foco = v.foco; guardar('semanas', { lunes, foco: v.foco }); pintar(); },
      });
      break;
    case 'nuevo': formulario(null); break;
    case 'editar': formulario(o); break;
  }
}

function formulario(o) {
  abrirFormulario({
    titulo: o ? 'Editar objetivo' : 'Nuevo objetivo de la semana',
    campos: [
      { nombre: 'texto', etiqueta: 'Qué', valor: o?.texto || '', obligatorio: true },
      { nombre: 'tipo', etiqueta: 'Cómo se cuenta', tipo: 'select', valor: o?.tipo || 'casilla', opciones: [['casilla', 'Hecho o no'], ['contador', 'Veces (con − y +)']] },
      { nombre: 'meta', etiqueta: 'Meta (solo si son veces)', tipo: 'number', valor: o?.meta ?? '' },
      { nombre: 'unidad', etiqueta: 'Unidad (opcional: veces, minutos…)', valor: o?.unidad || '' },
    ],
    alGuardar: v => {
      const fila = { id: o?.id || `sem-${lunes}-${nuevoId('o')}`, area: 'semana', tipo: v.tipo, texto: v.texto, meta: v.meta, unidad: v.unidad || '',
        fecha_limite: o?.fecha_limite || sumarDias(lunes, 6), paso: o?.paso ?? 1, cuenta: o?.cuenta ?? 0, hecho_el: o?.hecho_el ?? null, orden: o?.orden ?? objetivos.length + 1 };
      objetivos = o ? objetivos.map(x => x.id === o.id ? fila : x) : [...objetivos, fila];
      guardar('objetivos', fila);
      pintar();
    },
    alBorrar: o ? () => { objetivos = objetivos.filter(x => x.id !== o.id); borrar('objetivos', { id: o.id }); pintar(); } : null,
  });
}
