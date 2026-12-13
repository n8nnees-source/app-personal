// Pestaña «Hoy», el panel del día: foco de la semana, anillos de progreso, lo de ahora,
// las 3 de hoy, casillas del día, agenda, comidas y llamadas.
// Ningún texto personal aquí: todo sale de la base de datos.
import { leer, guardar, borrar } from './datos.js';
import { hoyISO, sumarDias, diaSemana, lunesDe, minutos, minutosAhora, partes, deISO, MESES_CORTOS, DIAS, DIAS_PLURAL } from './fechas.js';
import { esc, nuevoId, num, abrirFormulario } from './ui.js';

const TIPOS = [['tu', 'tú'], ['estudio', 'estudio'], ['comida', 'comida'], ['rezo', 'rezo'], ['negocio', 'negocio']];
const RESULTADOS = [['interesado', 'Interesado'], ['otro_dia', 'Llamar otro día'], ['no_coge', 'No lo coge'], ['no', 'No le interesa']];

// Iconos dibujados con SVG (sin emojis)
const ICONO_EDITAR = '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z"/></svg>';
const ICONO_DIANA = '<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="5"/><circle cx="12" cy="12" r="1.5" fill="currentColor"/></svg>';
const ICONO_TEL = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M22 16.9v3a2 2 0 0 1-2.2 2 19.8 19.8 0 0 1-8.6-3.1 19.5 19.5 0 0 1-6-6A19.8 19.8 0 0 1 2.1 4.2 2 2 0 0 1 4.1 2h3a2 2 0 0 1 2 1.7c.1 1 .4 1.9.7 2.8a2 2 0 0 1-.5 2.1L8 9.9a16 16 0 0 0 6 6l1.3-1.3a2 2 0 0 1 2.1-.4c.9.3 1.8.6 2.8.7a2 2 0 0 1 1.7 2Z"/></svg>';

let raiz = null;
let fecha, dia, foco = '', habitos = [], marcas = {}, llamadas = [], ajustes = {};
let verCasillasDe = 0;          // 0 = hoy, 1 = ayer
let editandoCasillas = false;   // modo «editar» de la cuadrícula de casillas
let verEmpresas = false;        // lista de empresas desplegada
const abiertos = new Set();     // <details> abiertos (para no cerrarlos al repintar)

export async function montar(el) {
  raiz = el;
  raiz.addEventListener('click', alHacerClic);
  // «toggle» no sube por el documento: se escucha en fase de captura
  raiz.addEventListener('toggle', e => {
    const k = e.target.dataset?.det;
    if (k) e.target.open ? abiertos.add(k) : abiertos.delete(k);
  }, true);
  setInterval(() => {   // cada minuto: reloj, tarjeta AHORA y, si toca, el día nuevo
    if (raiz.hidden || !dia) return;
    if (hoyISO() !== fecha) { refrescar(); return; }
    if (indiceAhora() !== idxAhora) { pintar(); return; }
    const r = raiz.querySelector('#reloj-hora');
    if (r) r.textContent = horaActual();
    const a = raiz.querySelector('#ahora-cont');
    if (a) a.innerHTML = tarjetaAhora();
  }, 30000);
  await refrescar();
}

export async function refrescar() {
  if (!raiz) return;
  fecha = hoyISO();
  const ds = diaSemana(fecha), lunes = lunesDe(fecha);
  const [filasDia, plantilla, sem, hab, hd, ll, aj] = await Promise.all([
    leer('dias', { filtro: q => q.eq('fecha', fecha), cache: 'dia:' + fecha }),
    leer('plantillas', { filtro: q => q.eq('dia_semana', ds), cache: 'plantilla:' + ds }),
    leer('semanas', { filtro: q => q.eq('lunes', lunes), cache: 'semana:' + lunes }),
    leer('habitos', { orden: 'orden' }),
    leer('habitos_dia', { filtro: q => q.gte('fecha', sumarDias(fecha, -400)), cache: 'habitos_dia' }),
    leer('llamadas', { orden: 'orden' }),
    leer('ajustes'),
  ]);
  dia = filasDia.find(d => d.fecha === fecha);
  if (!dia) {
    const p = plantilla[0];
    dia = { fecha, bloques: p?.bloques ?? [], comidas: p?.comidas ?? [], hechos: {}, nota: '', tres: [] };
    // Solo se crea el día desde la plantilla si sabemos seguro que no existe en el servidor
    // (si no, podríamos pisar un día que Claude ya ha escrito).
    if (p && filasDia.servidor && plantilla.servidor) guardar('dias', { ...dia });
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
  pintar();
}

// Bloques y comidas: ordenados por hora y con id (por si Claude escribió alguno sin id)
function normalizar(lista, prefijo) {
  return (Array.isArray(lista) ? lista : [])
    .map((x, i) => ({ ...x, id: x.id || prefijo + i, ...(prefijo === 'b' ? { detalles: Array.isArray(x.detalles) ? x.detalles : [] } : {}) }))
    .sort((a, b) => minutos(a.hora) - minutos(b.hora));
}

let idxAhora = -1;
function indiceAhora() {
  const m = minutosAhora();
  let k = -1;
  dia.bloques.forEach((b, i) => { if (minutos(b.hora) <= m) k = i; });
  return k;
}

const horaActual = () => new Date().toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' });
function duracion(m) {
  if (m < 60) return m + ' min';
  const h = Math.floor(m / 60), r = m % 60;
  return h + ' h' + (r ? ' ' + r + ' min' : '');
}
const botonEditar = (acc, extra, etiqueta) => `<button type="button" class="editar" data-acc="${acc}" ${extra} aria-label="${esc(etiqueta)}">${ICONO_EDITAR}</button>`;

// ---------- Pintar ----------
function pintar() {
  idxAhora = indiceAhora();
  raiz.innerHTML = `
    ${cabecera()}
    <div class="rejilla">
      <div class="col">${tarjetaAnillos()}<div id="ahora-cont">${tarjetaAhora()}</div></div>
      <div class="col">${tarjetaTres()}${tarjetaCasillas()}</div>
      <div class="col">${tarjetaAgenda()}${tarjetaComidas()}${tarjetaLlamadas()}</div>
    </div>`;
}

function cabecera() {
  const p = partes(fecha), d = deISO(fecha);
  return `<header class="cab-hoy">
    <div class="cab-titulo">
      <p class="sobre">${esc(p.dia)} · ${p.num} ${MESES_CORTOS[d.getMonth()]}</p>
      <h1>Panel de hoy</h1>
      ${dia.nota ? `<p class="sub">${esc(dia.nota)}</p>` : ''}
    </div>
    <button type="button" class="tarjeta foco" data-acc="editar-foco">
      <span class="foco-icono">${ICONO_DIANA}</span>
      <span class="foco-cuerpo"><span class="sobre">Foco de la semana</span>
        <span class="foco-txt${foco ? '' : ' vacio'}">${foco ? esc(foco) : 'Toca para escribir el foco de esta semana'}</span></span>
    </button>
    <div class="reloj"><b id="reloj-hora">${horaActual()}</b><span>el día acaba a las 5:00</span></div>
  </header>`;
}

// ----- Anillos de progreso -----
const kcalDe = cs => cs.reduce((s, c) => s + (Number(c.kcal) || 0), 0);

function tarjetaAnillos() {
  const nh = habitos.length, mh = marcadasEn(fecha);
  const bs = dia.bloques, hb = bs.filter(b => dia.hechos[b.id]).length;
  const kPlan = kcalDe(dia.comidas), kHecho = kcalDe(dia.comidas.filter(c => dia.hechos[c.id]));
  const medidas = [
    { r: 88, p: nh ? mh / nh : null, color: 'naranja' },
    { r: 70, p: bs.length ? hb / bs.length : null, color: 'azul' },
    { r: 52, p: kPlan ? Math.min(1, kHecho / kPlan) : null, color: 'verde' },
  ];
  const validas = medidas.filter(m => m.p !== null);
  const pct = validas.length ? Math.round(100 * validas.reduce((s, m) => s + m.p, 0) / validas.length) + '%' : '–';
  const anillo = ({ r, p, color }) => {
    const c = 2 * Math.PI * r;
    return `<circle cx="98" cy="98" r="${r}" class="fondo-${color}"/>` +
      (p ? `<circle cx="98" cy="98" r="${r}" class="trazo-${color}" stroke-dasharray="${(c * p).toFixed(1)} ${c.toFixed(1)}"/>` : '');
  };
  return `<section class="tarjeta anillos" aria-label="Progreso del día">
    <div class="anillo-caja">
      <svg viewBox="0 0 196 196" role="img" aria-label="Progreso del día: ${pct}">
        <g transform="rotate(-90 98 98)" fill="none" stroke-linecap="round" stroke-width="14">${medidas.map(anillo).join('')}</g>
      </svg>
      <div class="anillo-centro"><b>${pct}</b><span>DEL DÍA</span></div>
    </div>
    <dl class="leyenda-anillos">
      <div><dt class="naranja">Casillas</dt><dd>${mh}<small>/${nh}</small></dd></div>
      <div><dt class="azul">Horario</dt><dd>${hb}<small>/${bs.length}</small></dd></div>
      <div><dt class="verde">Kcal</dt><dd>${num(kHecho)}<small>/${num(kPlan)}</small></dd></div>
    </dl>
  </section>`;
}

// ----- AHORA -----
function tarjetaAhora() {
  const bs = dia.bloques;
  if (!bs.length) return '';
  const idx = indiceAhora(), b = bs[Math.max(0, idx)], sig = bs[Math.max(0, idx) + 1];
  const ini = minutos(b.hora), ahora = minutosAhora();
  const fin = b.hasta ? minutos(b.hasta) : sig ? minutos(sig.hora) : null;
  let estado = '', pct = null;
  if (idx < 0) estado = 'empieza en ' + duracion(ini - ahora);
  else if (fin !== null && fin > ini) {
    if (ahora < fin) { estado = 'quedan ' + duracion(fin - ahora); pct = (ahora - ini) / (fin - ini); }
    else estado = 'terminó a las ' + esc(b.hasta || sig.hora);
  }
  const hecho = !!dia.hechos[b.id];
  return `<section class="tarjeta ahora">
    <div class="ahora-cab"><span class="sobre">${idx < 0 ? 'A continuación' : 'Ahora'}</span><span class="ahora-estado">${estado}</span></div>
    <h2 class="ahora-titulo">${esc(b.titulo)}</h2>
    ${b.detalles.length ? `<ul class="ahora-det">${b.detalles.map(d => `<li>${esc(d)}</li>`).join('')}</ul>` : ''}
    ${b.motivo ? `<p class="ahora-motivo">${esc(b.motivo)}</p>` : ''}
    ${pct !== null ? `<div class="barra"><div style="width:${Math.round(pct * 100)}%"></div></div>` : ''}
    <div class="ahora-pie"><span>${esc(b.hora)}${b.hasta ? ' – ' + esc(b.hasta) : ''}</span><span>${sig ? 'Luego: ' + esc(sig.titulo) + ' · ' + esc(sig.hora) : 'Es lo último de hoy'}</span></div>
    <button type="button" class="btn ${hecho ? 'hecho' : 'main'}" data-acc="hecho" data-id="${esc(b.id)}" aria-pressed="${hecho}">${hecho ? 'Hecho ✓ · toca para desmarcar' : 'Marcar como hecho'}</button>
  </section>`;
}

// ----- Las 3 de hoy -----
function tarjetaTres() {
  const items = [0, 1, 2].map(i => {
    const t = dia.tres[i];
    if (!t?.texto) return `<button type="button" class="tres vacia" data-acc="editar-tres"><span class="tres-num">${i + 1}</span><span>Escribe la ${['primera', 'segunda', 'tercera'][i]}</span></button>`;
    return `<button type="button" class="tres" data-acc="tres" data-i="${i}" aria-pressed="${!!t.hecho}">
      <span class="tres-num">${t.hecho ? '✓' : i + 1}</span><span class="tres-txt">${esc(t.texto)}</span></button>`;
  }).join('');
  return `<section class="tarjeta">
    <div class="tarjeta-cab"><h2>Las 3 de hoy</h2>${botonEditar('editar-tres', '', 'Editar las 3 de hoy')}</div>
    <div class="lista-tres">${items}</div>
  </section>`;
}

// ----- Casillas del día -----
const necesarias = () => ajustes.casillas_para_ganar || Math.max(1, habitos.length - 1);
const marcadasEn = f => habitos.filter(h => marcas[f]?.[h.id] === true).length;
const ganado = f => habitos.length > 0 && marcadasEn(f) >= necesarias();

// Un nombre puede llevar {horas}: se cambia por el límite de móvil vigente en esa fecha
function nombreHabito(h, f) {
  if (!h.nombre.includes('{horas}')) return h.nombre;
  const lim = (ajustes.limites_movil || []).filter(l => l.desde <= f).sort((a, b) => a.desde < b.desde ? -1 : 1).pop();
  return h.nombre.replace('{horas}', lim ? lim.horas : '?');
}

function racha() {
  let i = ganado(hoyISO(0)) ? 0 : 1, r = 0;
  while (ganado(hoyISO(i))) { r++; i++; }
  return r;
}

function tarjetaCasillas() {
  if (!habitos.length) return `<section class="tarjeta"><h2>Casillas del día</h2><p class="vacio">Aún no hay casillas. Añade la primera (agua, pasos…).</p>
    <button type="button" class="btn main" data-acc="nuevo-habito">+ Añadir casilla</button></section>`;
  const f = hoyISO(verCasillasDe), n = marcadasEn(f), need = necesarias(), r = racha();
  const total = Object.keys(marcas).filter(ganado).length;
  return `<section class="tarjeta">
    <div class="tarjeta-cab"><h2>Casillas del día</h2><span class="racha-txt">racha ${r} ${r === 1 ? 'día' : 'días'}</span></div>
    <div class="fila-entre">
      <div class="seg">
        <button type="button" data-acc="casillas-de" data-v="0" aria-pressed="${verCasillasDe === 0}">Hoy</button>
        <button type="button" data-acc="casillas-de" data-v="1" aria-pressed="${verCasillasDe === 1}">Ayer</button>
      </div>
      <button type="button" class="btn-texto" data-acc="editar-casillas">${editandoCasillas ? 'Listo' : 'Editar'}</button>
    </div>
    <p class="sub">${n} de ${habitos.length} · ${n >= need ? 'día ganado' : `te faltan ${need - n} para ganar el día`} · ${total} ${total === 1 ? 'día ganado' : 'días ganados'} en total</p>
    <div class="cuadricula${editandoCasillas ? ' editando' : ''}">${habitos.map(h => {
      const on = marcas[f]?.[h.id] === true;
      return editandoCasillas
        ? `<button type="button" class="casilla" data-acc="editar-habito" data-id="${esc(h.id)}"><span class="casilla-icono">${ICONO_EDITAR}</span><span>${esc(nombreHabito(h, f))}</span></button>`
        : `<button type="button" class="casilla" data-acc="casilla" data-id="${esc(h.id)}" aria-pressed="${on}"><span class="circulo"></span><span>${esc(nombreHabito(h, f))}</span></button>`;
    }).join('')}</div>
    ${editandoCasillas ? '<button type="button" class="btn" data-acc="nuevo-habito">+ Añadir casilla</button>' : ''}
    <details data-det="calendario"${abiertos.has('calendario') ? ' open' : ''}><summary>Calendario de 5 semanas</summary>${calendario()}</details>
  </section>`;
}

function calendario() {
  const hoy = hoyISO(), inicio = sumarDias(lunesDe(hoy), -28);
  let celdas = '';
  for (let j = 0; j < 35; j++) {
    const f = sumarDias(inicio, j), d = deISO(f);
    if (f > hoy) { celdas += '<span class="cd fut"></span>'; continue; }
    const m = marcadasEn(f), cl = ganado(f) ? 'g' : m >= necesarias() - 2 && m > 0 ? 'm' : m > 0 ? 'l' : 'e';
    celdas += `<span class="cd ${cl}${f === hoy ? ' hoy' : ''}" title="${d.getDate()} ${MESES_CORTOS[d.getMonth()]}: ${m} de ${habitos.length}">${d.getDate()}</span>`;
  }
  return `<div class="calh"><span>L</span><span>M</span><span>X</span><span>J</span><span>V</span><span>S</span><span>D</span></div>
    <div class="cal">${celdas}</div>
    <div class="leyenda"><span><i class="g"></i>Ganado</span><span><i class="m"></i>Cerca</span><span><i class="l"></i>Lejos</span></div>`;
}

// ----- Agenda (el horario del día) -----
function tarjetaAgenda() {
  const bs = dia.bloques, nombreDias = DIAS_PLURAL[diaSemana(fecha) - 1];
  const filas = bs.map((b, i) => {
    const hecho = !!dia.hechos[b.id], ahora = i === idxAhora;
    const clase = hecho ? 'hecho' : ahora ? 'actual' : '';
    const det = !hecho && (b.detalles.length || b.motivo)
      ? `<details data-det="${esc(b.id)}"${abiertos.has(b.id) ? ' open' : ''}><summary>Detalles</summary>
          ${b.detalles.length ? `<ul>${b.detalles.map(d => `<li>${esc(d)}</li>`).join('')}</ul>` : ''}${b.motivo ? `<p class="motivo">${esc(b.motivo)}</p>` : ''}</details>` : '';
    return `<li class="ag ${clase}">
      <span class="ag-h">${esc(b.hora)}</span><span class="ag-barra" aria-hidden="true"></span>
      <div class="ag-cuerpo">
        <div class="ag-fila">
          <button type="button" class="ag-tick" data-acc="hecho" data-id="${esc(b.id)}" aria-pressed="${hecho}"><span class="circulo"></span><span class="ag-t">${esc(b.titulo)}</span></button>
          ${botonEditar('editar-bloque', `data-id="${esc(b.id)}"`, 'Editar ' + b.titulo)}
        </div>
        ${ahora ? '<p class="aqui">Estás aquí</p>' : ''}${det}
      </div></li>`;
  }).join('');
  return `<section class="tarjeta">
    <h2>Agenda</h2>
    ${bs.length ? `<ol class="agenda">${filas}</ol>` : `<p class="vacio">Aún no hay nada para hoy. Añade un bloque, guarda una plantilla para los ${esc(nombreDias)} o pídele a Claude que te escriba el día.</p>`}
    <div class="fila">
      <button type="button" class="btn main" data-acc="nuevo-bloque">+ Añadir bloque</button>
      ${bs.length ? `<button type="button" class="btn" data-acc="guardar-plantilla">Usar como plantilla de los ${esc(nombreDias)}</button>
      <button type="button" class="btn" data-acc="desmarcar">Desmarcar todo</button>` : ''}
    </div>
  </section>`;
}

// ----- Comidas -----
function tarjetaComidas() {
  const cs = dia.comidas, kPlan = kcalDe(cs), prot = cs.reduce((s, c) => s + (Number(c.proteina) || 0), 0);
  return `<section class="tarjeta">
    <h2>Comidas de hoy</h2>
    ${cs.length ? `<ol class="agenda comidas">${cs.map(c => {
      const hecho = !!dia.hechos[c.id];
      return `<li class="ag${hecho ? ' hecho' : ''}">
        <span class="ag-h">${esc(c.hora)}</span><span class="ag-barra" aria-hidden="true"></span>
        <div class="ag-cuerpo">
          <div class="ag-fila">
            <button type="button" class="ag-tick" data-acc="hecho" data-id="${esc(c.id)}" aria-pressed="${hecho}"><span class="circulo"></span><span class="ag-t">${esc(c.titulo)}</span></button>
            ${botonEditar('editar-comida', `data-id="${esc(c.id)}"`, 'Editar ' + c.titulo)}
          </div>
          ${c.texto ? `<p class="comida-txt">${esc(c.texto)}</p>` : ''}
          ${c.kcal || c.proteina ? `<p class="comida-mm">${c.kcal ? num(c.kcal) + ' kcal' : ''}${c.kcal && c.proteina ? ' · ' : ''}${c.proteina ? num(c.proteina) + ' g de proteína' : ''}</p>` : ''}
        </div></li>`;
    }).join('')}</ol>
    <p class="total">Total: unas ${num(kPlan)} kilocalorías y ${num(prot)} gramos de proteína</p>` : '<p class="vacio">Aún no hay comidas para hoy.</p>'}
    <div class="fila"><button type="button" class="btn" data-acc="nueva-comida">+ Añadir comida</button></div>
  </section>`;
}

// ----- Llamadas -----
function enlaceTel(t) {
  const d = String(t).replace(/[^\d+]/g, '');
  return /^[6-9]\d{8}$/.test(d) ? '+34' + d : d;
}

function tarjetaLlamadas() {
  const meta = ajustes.meta_llamadas || 10, lunes = lunesDe(fecha);
  const n = llamadas.filter(l => l.resultado && l.fecha && l.fecha >= lunes).length;
  const c = 2 * Math.PI * 34, p = Math.min(1, n / meta);
  const guion = (ajustes.guion || '').trim();
  const pendientes = llamadas.filter(l => !l.resultado).length;
  return `<section class="tarjeta">
    <div class="llamadas-top">
      <div class="mini-anillo">
        <svg viewBox="0 0 84 84" role="img" aria-label="Llamadas de la semana: ${n} de ${meta}">
          <circle cx="42" cy="42" r="34" class="fondo-azul" fill="none" stroke-width="10"/>
          ${p ? `<circle cx="42" cy="42" r="34" class="trazo-azul" fill="none" stroke-width="10" stroke-linecap="round" transform="rotate(-90 42 42)" stroke-dasharray="${(c * p).toFixed(1)} ${c.toFixed(1)}"/>` : ''}
        </svg>
        <b>${n}<small>/${meta}</small></b>
      </div>
      <div class="llamadas-txt">
        <h2>Llamadas de la semana</h2>
        <p class="sub">${llamadas.length ? `${llamadas.length} ${llamadas.length === 1 ? 'empresa' : 'empresas'} en la lista · ${pendientes} sin llamar` : 'Aún no hay empresas en la lista.'}</p>
        <button type="button" class="btn azul" data-acc="ver-empresas" aria-expanded="${verEmpresas}">${verEmpresas ? 'Ocultar empresas' : 'Ver empresas y guion'}</button>
      </div>
    </div>
    ${verEmpresas ? `
      ${llamadas.length ? `<ul class="empresas">${llamadas.map(l => `<li>
          <div class="nm"><span>${esc(l.empresa)}</span>
            <span class="nm-der">${l.telefono ? `<a href="tel:${esc(enlaceTel(l.telefono))}">${ICONO_TEL} ${esc(l.telefono)}</a>` : ''}
            ${botonEditar('editar-empresa', `data-id="${esc(l.id)}"`, 'Editar ' + l.empresa)}</span></div>
          <div class="rs">${RESULTADOS.map(([v, t]) => `<button type="button" data-acc="resultado" data-id="${esc(l.id)}" data-v="${v}" aria-pressed="${l.resultado === v}">${t}</button>`).join('')}</div>
        </li>`).join('')}</ul>` : ''}
      ${guion ? `<div class="guion"><p class="sobre">Qué decir</p>${guion.split('\n').filter(Boolean).map(x => `<p>${esc(x)}</p>`).join('')}</div>` : ''}
      <div class="fila">
        <button type="button" class="btn" data-acc="nueva-empresa">+ Añadir empresa</button>
        <button type="button" class="btn" data-acc="editar-guion">${guion ? 'Editar guion' : '+ Escribir guion'}</button>
      </div>` : ''}
  </section>`;
}

// ---------- Acciones ----------
function alternarHecho(id) {
  if (dia.hechos[id]) delete dia.hechos[id]; else dia.hechos[id] = true;
  guardar('dias', { fecha, hechos: { ...dia.hechos } });
  pintar();
}

function guardarBloques() {
  dia.bloques = normalizar(dia.bloques, 'b');
  guardar('dias', { fecha, bloques: dia.bloques, comidas: dia.comidas, hechos: dia.hechos, nota: dia.nota || '', tres: dia.tres });
  pintar();
}

function alHacerClic(e) {
  const el = e.target.closest('button[data-acc]');
  if (!el) return;
  const { acc, id } = el.dataset;
  switch (acc) {
    case 'hecho': alternarHecho(id); break;
    case 'casillas-de': verCasillasDe = Number(el.dataset.v); pintar(); break;
    case 'editar-casillas': editandoCasillas = !editandoCasillas; pintar(); break;
    case 'casilla': {
      const f = hoyISO(verCasillasDe), m = { ...(marcas[f] || {}) };
      if (m[id]) delete m[id]; else m[id] = true;
      marcas[f] = m;
      guardar('habitos_dia', { fecha: f, marcadas: m });
      pintar();
      break;
    }
    case 'tres': {
      const i = Number(el.dataset.i);
      dia.tres = dia.tres.map((t, j) => j === i ? { ...t, hecho: !t.hecho } : t);
      guardar('dias', { fecha, tres: dia.tres });
      pintar();
      break;
    }
    case 'editar-tres': formularioTres(); break;
    case 'editar-foco': formularioFoco(); break;
    case 'nuevo-bloque': formularioBloque(null); break;
    case 'editar-bloque': formularioBloque(dia.bloques.find(b => b.id === id)); break;
    case 'desmarcar':
      if (confirm('¿Desmarcar todos los bloques y comidas de hoy?')) { dia.hechos = {}; guardar('dias', { fecha, hechos: {} }); pintar(); }
      break;
    case 'guardar-plantilla': {
      const nombre = DIAS[diaSemana(fecha) - 1], plural = DIAS_PLURAL[diaSemana(fecha) - 1];
      if (!confirm(`¿Guardar el horario y las comidas de hoy como plantilla de todos los ${plural}? Se copiará cada ${nombre} que no tenga ya su día.`)) return;
      guardar('plantillas', { dia_semana: diaSemana(fecha), bloques: dia.bloques, comidas: dia.comidas });
      alert(`Guardado como plantilla de los ${plural}.`);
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
        titulo: 'Guion de llamadas',
        campos: [{ nombre: 'guion', etiqueta: 'Qué decir (cada línea, un párrafo)', tipo: 'textarea', filas: 8, valor: ajustes.guion || '' }],
        alGuardar: v => { ajustes = { ...ajustes, guion: v.guion }; guardar('ajustes', { datos: ajustes }); pintar(); },
      });
      break;
  }
}

function formularioFoco() {
  const lunes = lunesDe(fecha), d = deISO(lunes);
  abrirFormulario({
    titulo: 'Foco de la semana',
    campos: [{ nombre: 'foco', etiqueta: `Lo más importante de la semana del lunes ${d.getDate()} de ${MESES_CORTOS[d.getMonth()]}`, valor: foco }],
    alGuardar: v => { foco = v.foco; guardar('semanas', { lunes, foco: v.foco }); pintar(); },
  });
}

function formularioTres() {
  const t = i => dia.tres[i]?.texto || '';
  abrirFormulario({
    titulo: 'Las 3 de hoy',
    campos: [0, 1, 2].map(i => ({ nombre: 't' + i, etiqueta: `${i + 1}. ${['Lo primero', 'Lo segundo', 'Lo tercero'][i]}`, valor: t(i) })),
    alGuardar: v => {
      // Si una no cambia de texto, conserva si estaba hecha
      dia.tres = [0, 1, 2].map(i => v['t' + i] ? { texto: v['t' + i], hecho: v['t' + i] === t(i) ? !!dia.tres[i]?.hecho : false } : null).filter(Boolean);
      guardar('dias', { fecha, tres: dia.tres });
      pintar();
    },
  });
}

function formularioBloque(b) {
  abrirFormulario({
    titulo: b ? 'Editar bloque' : 'Nuevo bloque',
    campos: [
      { nombre: 'hora', etiqueta: 'Hora', tipo: 'time', valor: b?.hora || '', obligatorio: true },
      { nombre: 'hasta', etiqueta: 'Hasta (opcional)', tipo: 'time', valor: b?.hasta || '' },
      { nombre: 'tipo', etiqueta: 'Tipo', tipo: 'select', opciones: TIPOS, valor: b?.tipo || 'tu' },
      { nombre: 'titulo', etiqueta: 'Qué', valor: b?.titulo || '', obligatorio: true },
      { nombre: 'detalles', etiqueta: 'Detalles (uno por línea)', tipo: 'lineas', valor: b?.detalles || [], filas: 5 },
      { nombre: 'motivo', etiqueta: 'Por qué importa (opcional)', valor: b?.motivo || '' },
    ],
    alGuardar: v => {
      const nuevo = { id: b?.id || nuevoId('b'), hora: v.hora, hasta: v.hasta || null, tipo: v.tipo, titulo: v.titulo, detalles: v.detalles, motivo: v.motivo || null };
      dia.bloques = b ? dia.bloques.map(x => x.id === b.id ? nuevo : x) : [...dia.bloques, nuevo];
      guardarBloques();
    },
    alBorrar: b ? () => {
      dia.bloques = dia.bloques.filter(x => x.id !== b.id);
      delete dia.hechos[b.id];
      guardarBloques();
    } : null,
  });
}

function formularioHabito(h) {
  abrirFormulario({
    titulo: h ? 'Editar casilla' : 'Nueva casilla',
    campos: [
      { nombre: 'nombre', etiqueta: 'Nombre', valor: h?.nombre || '', obligatorio: true, ayuda: 'Puedes escribir {horas} y se cambia por tu límite de móvil del mes.' },
      { nombre: 'orden', etiqueta: 'Posición (1 = la primera)', tipo: 'number', valor: h ? h.orden : habitos.length + 1 },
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
    titulo: c ? 'Editar comida' : 'Nueva comida',
    campos: [
      { nombre: 'hora', etiqueta: 'Hora (o «Al volver»…)', valor: c?.hora || '', obligatorio: true },
      { nombre: 'titulo', etiqueta: 'Nombre', valor: c?.titulo || '', obligatorio: true },
      { nombre: 'texto', etiqueta: 'Qué comes', tipo: 'textarea', valor: c?.texto || '', filas: 3 },
      { nombre: 'kcal', etiqueta: 'Kilocalorías (aprox.)', tipo: 'number', valor: c?.kcal ?? '' },
      { nombre: 'proteina', etiqueta: 'Gramos de proteína (aprox.)', tipo: 'number', valor: c?.proteina ?? '' },
    ],
    alGuardar: v => {
      const nueva = { id: c?.id || nuevoId('c'), hora: v.hora, titulo: v.titulo, texto: v.texto, kcal: v.kcal, proteina: v.proteina };
      dia.comidas = normalizar(c ? dia.comidas.map(x => x.id === c.id ? nueva : x) : [...dia.comidas, nueva], 'c');
      guardar('dias', { fecha, comidas: dia.comidas });
      pintar();
    },
    alBorrar: c ? () => {
      dia.comidas = dia.comidas.filter(x => x.id !== c.id);
      delete dia.hechos[c.id];
      guardar('dias', { fecha, comidas: dia.comidas, hechos: dia.hechos });
      pintar();
    } : null,
  });
}

function formularioEmpresa(l) {
  abrirFormulario({
    titulo: l ? 'Editar empresa' : 'Nueva empresa',
    campos: [
      { nombre: 'empresa', etiqueta: 'Empresa', valor: l?.empresa || '', obligatorio: true },
      { nombre: 'telefono', etiqueta: 'Teléfono', tipo: 'tel', valor: l?.telefono || '' },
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
