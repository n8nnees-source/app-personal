// Pestaña «Hoy»: lo de ahora, el horario con casillas, las casillas del día, las comidas y las llamadas.
// Ningún texto personal aquí: todo sale de la base de datos.
import { leer, guardar, borrar } from './datos.js';
import { hoyISO, sumarDias, diaSemana, lunesDe, minutos, minutosAhora, partes, deISO, MESES_CORTOS, DIAS, DIAS_PLURAL } from './fechas.js';
import { esc, nuevoId, num, abrirFormulario } from './ui.js';

const TIPOS = [['tu', 'tú'], ['estudio', 'estudio'], ['comida', 'comida'], ['rezo', 'rezo'], ['negocio', 'negocio']];
const NOMBRE_TIPO = Object.fromEntries(TIPOS);
const RESULTADOS = [['interesado', 'Interesado'], ['otro_dia', 'Llamar otro día'], ['no_coge', 'No lo coge'], ['no', 'No le interesa']];

let raiz = null;
let fecha, dia, habitos = [], marcas = {}, llamadas = [], ajustes = {};
let verCasillasDe = 0;  // 0 = hoy, 1 = ayer
let verAntes = false;   // mostrar bloques ya pasados
let idxAhora = -1;

export async function montar(el) {
  raiz = el;
  raiz.addEventListener('click', alHacerClic);
  raiz.addEventListener('change', alCambiar);
  setInterval(() => {   // cada minuto: ¿ha cambiado el bloque actual o el día?
    if (!raiz.isConnected || raiz.hidden) return;
    if (hoyISO() !== fecha) refrescar();
    else if (indiceAhora() !== idxAhora) pintar();
  }, 60000);
  await refrescar();
}

export async function refrescar() {
  if (!raiz) return;
  fecha = hoyISO();
  const ds = diaSemana(fecha);
  const [filasDia, plantilla, hab, hd, ll, aj] = await Promise.all([
    leer('dias', { filtro: q => q.eq('fecha', fecha), cache: 'dia:' + fecha }),
    leer('plantillas', { filtro: q => q.eq('dia_semana', ds), cache: 'plantilla:' + ds }),
    leer('habitos', { orden: 'orden' }),
    leer('habitos_dia', { filtro: q => q.gte('fecha', sumarDias(fecha, -400)), cache: 'habitos_dia' }),
    leer('llamadas', { orden: 'orden' }),
    leer('ajustes'),
  ]);
  dia = filasDia.find(d => d.fecha === fecha);
  if (!dia) {
    const p = plantilla[0];
    dia = { fecha, bloques: p?.bloques ?? [], comidas: p?.comidas ?? [], hechos: {}, nota: '' };
    // Solo se crea el día desde la plantilla si sabemos seguro que no existe en el servidor
    // (si no, podríamos pisar un día que Claude ya ha escrito).
    if (p && filasDia.servidor && plantilla.servidor) guardar('dias', { ...dia });
  }
  dia.bloques = normalizarBloques(dia.bloques);
  dia.hechos ??= {};
  dia.comidas ??= [];
  habitos = hab.filter(h => h.activo !== false);
  marcas = Object.fromEntries(hd.map(f => [f.fecha, f.marcadas || {}]));
  llamadas = ll;
  ajustes = aj[0]?.datos ?? {};
  pintar();
}

// Bloques ordenados por hora y con id (por si Claude escribió alguno sin id)
function normalizarBloques(bloques) {
  return (Array.isArray(bloques) ? bloques : [])
    .map((b, i) => ({ ...b, id: b.id || 'b' + i, detalles: Array.isArray(b.detalles) ? b.detalles : [] }))
    .sort((a, b) => minutos(a.hora) - minutos(b.hora));
}

function indiceAhora() {
  const m = minutosAhora();
  let k = -1;
  dia.bloques.forEach((b, i) => { if (minutos(b.hora) <= m) k = i; });
  return k;
}

// ---------- Pintar ----------
function pintar() {
  idxAhora = indiceAhora();
  const p = partes(fecha);
  raiz.innerHTML = `
    <header class="cabecera">
      <h1>${esc(p.dia)} ${p.num}</h1>
      <p class="sub">${esc(p.mes)}${dia.nota ? ' · ' + esc(dia.nota) : ''}</p>
    </header>
    ${tarjetaAhora()}
    ${tarjetaCasillas()}
    ${tarjetaHorario()}
    ${tarjetaComidas()}
    ${tarjetaLlamadas()}`;
}

function tarjetaAhora() {
  if (idxAhora < 0) return '';
  const b = dia.bloques[idxAhora], sig = dia.bloques[idxAhora + 1], hecho = !!dia.hechos[b.id];
  return `<div class="card accent ahora">
    <span class="etiqueta-ahora">AHORA</span>
    <p class="grande">${esc(b.hora)}${b.hasta ? '–' + esc(b.hasta) : ''} · ${esc(b.titulo)}</p>
    ${b.detalles.length ? `<ul>${b.detalles.map(d => `<li>${esc(d)}</li>`).join('')}</ul>` : ''}
    ${b.motivo ? `<p class="motivo">${esc(b.motivo)}</p>` : ''}
    <div class="fila"><button type="button" class="btn main${hecho ? ' on' : ''}" data-acc="hecho" data-id="${esc(b.id)}">${hecho ? 'Hecho ✓ (toca para desmarcar)' : 'Marcar como hecho'}</button></div>
    <p class="sub">${sig ? 'Después: ' + esc(sig.hora) + ' · ' + esc(sig.titulo) : 'Es lo último de hoy'}</p>
  </div>`;
}

function tarjetaHorario() {
  const bs = dia.bloques, n = bs.filter(b => dia.hechos[b.id]).length;
  const pasados = Math.max(0, idxAhora);
  const lista = bs.map((b, i) => {
    const hecho = !!dia.hechos[b.id], oculto = i < idxAhora && !verAntes;
    if (oculto) return '';
    return `<li class="${esc(b.tipo)}${hecho ? ' hecho' : ''}${i === idxAhora ? ' ahora' : ''}">
      <div class="t">${esc(b.hora)}${b.hasta ? `<small>a ${esc(b.hasta)}</small>` : ''}</div>
      <div class="b">
        <div class="b-cab">
          <label><input type="checkbox" data-acc="hecho" data-id="${esc(b.id)}"${hecho ? ' checked' : ''}>
            <span class="ttl">${esc(b.titulo)}<span class="tag ${esc(b.tipo)}">${esc(NOMBRE_TIPO[b.tipo] || b.tipo)}</span></span></label>
          <button type="button" class="editar" data-acc="editar-bloque" data-id="${esc(b.id)}" aria-label="Editar ${esc(b.titulo)}">✎</button>
        </div>
        ${b.detalles.length && !(hecho && i < idxAhora) ? `<ul>${b.detalles.map(d => `<li>${esc(d)}</li>`).join('')}</ul>` : ''}
        ${b.motivo && !(hecho && i < idxAhora) ? `<p class="motivo">${esc(b.motivo)}</p>` : ''}
      </div></li>`;
  }).join('');
  return `<div class="card">
    <h2>Horario</h2>
    ${bs.length ? `<div class="prog"><span>${n} de ${bs.length} hechos</span><div class="track"><div class="fill" style="width:${100 * n / bs.length}%"></div></div></div>` : ''}
    ${pasados > 0 ? `<button type="button" class="btn" data-acc="ver-antes">${verAntes ? 'Ocultar lo de antes' : `Ver lo de antes (${pasados})`}</button>` : ''}
    ${bs.length ? `<ol class="tl">${lista}</ol>` : `<p class="vacio">Aún no hay nada para hoy. Añade un bloque, guarda una plantilla para los ${esc(DIAS_PLURAL[diaSemana(fecha) - 1])} o pídele a Claude que te escriba el día.</p>`}
    <div class="fila">
      <button type="button" class="btn main" data-acc="nuevo-bloque">+ Añadir bloque</button>
      ${bs.length ? `<button type="button" class="btn" data-acc="guardar-plantilla">Usar como plantilla de los ${esc(DIAS_PLURAL[diaSemana(fecha) - 1])}</button>
      <button type="button" class="btn" data-acc="desmarcar">Desmarcar todo</button>` : ''}
    </div>
  </div>`;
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

function tarjetaCasillas() {
  if (!habitos.length) return `<div class="card"><h2>Casillas del día</h2><p class="vacio">Aún no hay casillas. Añade la primera (agua, pasos…).</p>
    <div class="fila"><button type="button" class="btn main" data-acc="nuevo-habito">+ Añadir casilla</button></div></div>`;
  const f = hoyISO(verCasillasDe), n = marcadasEn(f), need = necesarias();
  let i = ganado(hoyISO(0)) ? 0 : 1, racha = 0;
  while (ganado(hoyISO(i))) { racha++; i++; }
  const total = Object.keys(marcas).filter(ganado).length;
  return `<div class="card">
    <h2>Casillas del día</h2>
    <p class="sub">Ganas el día con ${need} de ${habitos.length}.</p>
    <div class="seg">
      <button type="button" data-acc="casillas-de" data-v="0" aria-pressed="${verCasillasDe === 0}">Hoy</button>
      <button type="button" data-acc="casillas-de" data-v="1" aria-pressed="${verCasillasDe === 1}">Ayer</button>
    </div>
    <div class="prog"><span>${n} de ${habitos.length}${n >= need ? ' · día ganado' : ` · te faltan ${need - n}`}</span><div class="track"><div class="fill${n >= need ? ' ok' : ''}" style="width:${100 * n / habitos.length}%"></div></div></div>
    <ul class="checks">${habitos.map(h => {
      const on = marcas[f]?.[h.id] === true;
      return `<li class="${on ? 'hecho' : ''}"><label><input type="checkbox" data-acc="casilla" data-id="${esc(h.id)}"${on ? ' checked' : ''}><span>${esc(nombreHabito(h, f))}</span></label>
        <button type="button" class="editar" data-acc="editar-habito" data-id="${esc(h.id)}" aria-label="Editar casilla">✎</button></li>`;
    }).join('')}</ul>
    <div class="racha"><div><b>${racha}</b><span>días ganados seguidos</span></div><div><b>${total}</b><span>días ganados en total</span></div></div>
    ${calendario()}
    <div class="fila"><button type="button" class="btn" data-acc="nuevo-habito">+ Añadir casilla</button></div>
  </div>`;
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

// ----- Comidas -----
function tarjetaComidas() {
  const cs = dia.comidas;
  const kcal = cs.reduce((s, c) => s + (Number(c.kcal) || 0), 0), prot = cs.reduce((s, c) => s + (Number(c.proteina) || 0), 0);
  return `<div class="card cool">
    <h2>Lo que comes hoy</h2>
    ${cs.length ? `<div class="comidas">${cs.map((c, i) => `<div class="comida">
        <div class="t">${esc(c.hora)}</div>
        <div><div class="b-cab"><b>${esc(c.titulo)}</b><button type="button" class="editar" data-acc="editar-comida" data-i="${i}" aria-label="Editar comida">✎</button></div>
        ${c.texto ? `<p>${esc(c.texto)}</p>` : ''}
        ${c.kcal || c.proteina ? `<span class="mm">${c.kcal ? 'Unas ' + num(c.kcal) + ' kilocalorías' : ''}${c.kcal && c.proteina ? ' · ' : ''}${c.proteina ? 'unos ' + num(c.proteina) + ' gramos de proteína' : ''}</span>` : ''}</div>
      </div>`).join('')}
      <div class="comida total"><div class="t">Total</div><div><b>Unas ${num(kcal)} kilocalorías y unos ${num(prot)} gramos de proteína</b></div></div></div>`
      : '<p class="vacio">Aún no hay comidas para hoy.</p>'}
    <div class="fila"><button type="button" class="btn" data-acc="nueva-comida">+ Añadir comida</button></div>
  </div>`;
}

// ----- Llamadas -----
function enlaceTel(t) {
  const d = String(t).replace(/[^\d+]/g, '');
  return /^[6-9]\d{8}$/.test(d) ? '+34' + d : d;
}

function tarjetaLlamadas() {
  const meta = ajustes.meta_llamadas || 10, lunes = lunesDe(fecha);
  const n = llamadas.filter(l => l.resultado && l.fecha && l.fecha >= lunes).length;
  const guion = (ajustes.guion || '').trim();
  return `<div class="card accent">
    <h2>Negocio: llamadas de la semana</h2>
    <div class="negtop"><b>${n}</b><span>de ${meta} llamadas esta semana${n >= meta ? ' · objetivo cumplido' : ''}</span></div>
    <div class="prog"><div class="track"><div class="fill${n >= meta ? ' ok' : ''}" style="width:${Math.min(100, 100 * n / meta)}%"></div></div></div>
    ${llamadas.length ? `<ul class="empresas">${llamadas.map(l => `<li>
        <div class="nm"><span>${esc(l.empresa)}</span>
          <span class="nm-der">${l.telefono ? `<a href="tel:${esc(enlaceTel(l.telefono))}">📞 ${esc(l.telefono)}</a>` : ''}
          <button type="button" class="editar" data-acc="editar-empresa" data-id="${esc(l.id)}" aria-label="Editar ${esc(l.empresa)}">✎</button></span></div>
        <div class="rs">${RESULTADOS.map(([v, t]) => `<button type="button" class="${v === 'no' || v === 'no_coge' ? 'neg' : ''}" data-acc="resultado" data-id="${esc(l.id)}" data-v="${v}" aria-pressed="${l.resultado === v}">${t}</button>`).join('')}</div>
      </li>`).join('')}</ul>` : '<p class="vacio">Aún no hay empresas en la lista.</p>'}
    ${guion ? `<div class="guion"><p><b>Qué decir</b></p>${guion.split('\n').filter(Boolean).map(l => `<p>${esc(l)}</p>`).join('')}</div>` : ''}
    <div class="fila">
      <button type="button" class="btn" data-acc="nueva-empresa">+ Añadir empresa</button>
      <button type="button" class="btn" data-acc="editar-guion">${guion ? 'Editar guion' : '+ Escribir guion'}</button>
    </div>
  </div>`;
}

// ---------- Acciones ----------
function alCambiar(e) {
  const el = e.target, acc = el.dataset?.acc;
  if (acc === 'hecho') alternarHecho(el.dataset.id);
  else if (acc === 'casilla') {
    const f = hoyISO(verCasillasDe), m = { ...(marcas[f] || {}) };
    if (el.checked) m[el.dataset.id] = true; else delete m[el.dataset.id];
    marcas[f] = m;
    guardar('habitos_dia', { fecha: f, marcadas: m });
    pintar();
  }
}

function alternarHecho(id) {
  if (dia.hechos[id]) delete dia.hechos[id]; else dia.hechos[id] = true;
  guardar('dias', { fecha, hechos: { ...dia.hechos } });
  pintar();
}

function guardarBloques() {
  dia.bloques = normalizarBloques(dia.bloques);
  guardar('dias', { fecha, bloques: dia.bloques, comidas: dia.comidas, hechos: dia.hechos, nota: dia.nota || '' });
  pintar();
}

function alHacerClic(e) {
  const el = e.target.closest('button[data-acc]');
  if (!el) return;
  const { acc, id } = el.dataset;
  switch (acc) {
    case 'hecho': alternarHecho(id); break;
    case 'ver-antes': verAntes = !verAntes; pintar(); break;
    case 'casillas-de': verCasillasDe = Number(el.dataset.v); pintar(); break;
    case 'nuevo-bloque': formularioBloque(null); break;
    case 'editar-bloque': formularioBloque(dia.bloques.find(b => b.id === id)); break;
    case 'desmarcar':
      if (confirm('¿Desmarcar todos los bloques de hoy?')) { dia.hechos = {}; guardar('dias', { fecha, hechos: {} }); pintar(); }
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
    case 'editar-comida': formularioComida(Number(el.dataset.i)); break;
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

function formularioComida(i) {
  const c = i === null ? null : dia.comidas[i];
  abrirFormulario({
    titulo: c ? 'Editar comida' : 'Nueva comida',
    campos: [
      { nombre: 'hora', etiqueta: 'Hora (o «Al volver», «Hecho»…)', valor: c?.hora || '', obligatorio: true },
      { nombre: 'titulo', etiqueta: 'Nombre', valor: c?.titulo || '', obligatorio: true },
      { nombre: 'texto', etiqueta: 'Qué comes', tipo: 'textarea', valor: c?.texto || '', filas: 3 },
      { nombre: 'kcal', etiqueta: 'Kilocalorías (aprox.)', tipo: 'number', valor: c?.kcal ?? '' },
      { nombre: 'proteina', etiqueta: 'Gramos de proteína (aprox.)', tipo: 'number', valor: c?.proteina ?? '' },
    ],
    alGuardar: v => {
      const nueva = { hora: v.hora, titulo: v.titulo, texto: v.texto, kcal: v.kcal, proteina: v.proteina };
      dia.comidas = c ? dia.comidas.map((x, j) => j === i ? nueva : x) : [...dia.comidas, nueva];
      dia.comidas.sort((a, b) => minutos(a.hora) - minutos(b.hora));
      guardar('dias', { fecha, comidas: dia.comidas });
      pintar();
    },
    alBorrar: c ? () => { dia.comidas = dia.comidas.filter((_, j) => j !== i); guardar('dias', { fecha, comidas: dia.comidas }); pintar(); } : null,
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
