// Utilidades de pantalla que comparten todas las pestañas.

// Escapa texto antes de meterlo en HTML: evita que un texto con < o > rompa la página
// (o ejecute código: es la defensa contra XSS, «cross-site scripting»).
export const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

export const nuevoId = (prefijo = 'x') => prefijo + Date.now().toString(36) + Math.random().toString(36).slice(2, 5);

// 3705 → «3.705». useGrouping 'always': en español, por norma, 1900 sale sin punto; aquí lo queremos siempre.
export const num = (n, dec = 0) => Number(n || 0).toLocaleString('es-ES', { maximumFractionDigits: dec, useGrouping: 'always' });

function campoHTML(c) {
  const id = 'f-' + c.nombre;
  const v = c.valor ?? '';
  const req = c.obligatorio ? ' required' : '';
  let control;
  if (c.tipo === 'textarea' || c.tipo === 'lineas') {
    const texto = Array.isArray(v) ? v.join('\n') : v;
    control = `<textarea id="${id}" name="${c.nombre}" rows="${c.filas || 4}"${req}>${esc(texto)}</textarea>`;
  } else if (c.tipo === 'select') {
    control = `<select id="${id}" name="${c.nombre}">${c.opciones.map(([val, txt]) =>
      `<option value="${esc(val)}"${val === v ? ' selected' : ''}>${esc(txt)}</option>`).join('')}</select>`;
  } else if (c.tipo === 'number') {
    control = `<input id="${id}" name="${c.nombre}" type="text" inputmode="decimal" value="${esc(v)}"${req}>`;
  } else {
    control = `<input id="${id}" name="${c.nombre}" type="${c.tipo || 'text'}" value="${esc(v)}"${req}>`;
  }
  return `<label class="campo" for="${id}"><span>${esc(c.etiqueta)}</span>${control}${c.ayuda ? `<small>${esc(c.ayuda)}</small>` : ''}</label>`;
}

// Abre una ventana con un formulario. campos: [{nombre, etiqueta, tipo, valor, opciones, obligatorio, ayuda}]
// tipo: text | time | number | textarea | lineas (una entrada por línea → lista) | select
export function abrirFormulario({ titulo, campos, alGuardar, alBorrar }) {
  const dlg = document.getElementById('dlg');
  dlg.innerHTML = `<form class="form" novalidate>
    <h2>${esc(titulo)}</h2>
    ${campos.map(campoHTML).join('')}
    <div class="form-botones">
      ${alBorrar ? '<button type="button" class="btn peligro" data-x="borrar">Borrar</button>' : ''}
      <span class="hueco"></span>
      <button type="button" class="btn" data-x="cancelar">Cancelar</button>
      <button type="submit" class="btn main">Guardar</button>
    </div></form>`;
  const form = dlg.querySelector('form');
  form.addEventListener('submit', e => {
    e.preventDefault();
    if (!form.reportValidity()) return;
    const v = {};
    for (const c of campos) {
      let x = form.elements[c.nombre].value;
      if (c.tipo === 'number') {
        x = x.trim() === '' ? null : Number(x.replace(',', '.'));
        if (x !== null && !Number.isFinite(x)) { form.elements[c.nombre].focus(); return; }
      }
      if (c.tipo === 'lineas') x = x.split('\n').map(s => s.trim()).filter(Boolean);
      if (typeof x === 'string') x = x.trim();
      v[c.nombre] = x;
    }
    dlg.close();
    alGuardar(v);
  });
  form.querySelector('[data-x=cancelar]').addEventListener('click', () => dlg.close());
  form.querySelector('[data-x=borrar]')?.addEventListener('click', () => {
    if (confirm('¿Seguro que quieres borrarlo?')) { dlg.close(); alBorrar(); }
  });
  dlg.showModal();
}

// Ventana con varias opciones en botones grandes. Devuelve el valor elegido, o null si se cierra.
// opciones: [{ valor, texto, detalle?, clase? }] (clase: 'main' para la principal, 'peligro' para borrar)
export function elegir({ titulo, texto = '', opciones }) {
  const dlg = document.getElementById('dlg');
  dlg.innerHTML = `<form class="form elegir" method="dialog">
    <h2>${esc(titulo)}</h2>${texto ? `<p class="etiqueta">${esc(texto)}</p>` : ''}
    <div class="elegir-ops">${opciones.map(o => `<button type="submit" class="btn ${o.clase || ''}" value="${esc(o.valor)}">
      <span>${esc(o.texto)}</span>${o.detalle ? `<small>${esc(o.detalle)}</small>` : ''}</button>`).join('')}
      <button type="submit" class="btn enlace-btn" value="">Cancelar</button></div></form>`;
  return new Promise(ok => {
    dlg.addEventListener('close', () => ok(dlg.returnValue || null), { once: true });
    dlg.returnValue = '';
    dlg.showModal();
  });
}

// Cabecera grande de una pestaña (como la del Calendario): estado pequeño arriba, título con punto cereza y línea.
// estado y derecha ya vienen en HTML (escapados por quien llama).
export function cabeceraGrande(titulo, estado, derecha = '') {
  const letras = Array.from(titulo).map((c, i) => c === ' ' ? ' ' : `<span class="letra" style="--l:${i}">${esc(c)}</span>`).join('');
  return `<header class="cal-cab ap">
    <p class="estado-ahora"><span class="punto" aria-hidden="true"></span><span>${estado}</span></p>
    <div class="cal-cab-fila">
      <div class="cal-titulo">
        <h1 class="titulo-ahora" aria-label="${esc(titulo)}"><span aria-hidden="true">${letras}<span class="letra punto-final" style="--l:${Array.from(titulo).length}">.</span></span></h1>
        <span class="linea" aria-hidden="true"></span>
      </div>
      ${derecha ? `<div class="mes-nav">${derecha}</div>` : ''}
    </div>
  </header>`;
}

// Abrir la pestaña Hoy en un día concreto (lo escucha app.js)
export const irADia = fecha => window.dispatchEvent(new CustomEvent('ir-dia', { detail: fecha }));

export const ICONO_EDITAR = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z"/></svg>';
export const CHECK = '<svg viewBox="0 0 16 16" aria-hidden="true"><path class="check" pathLength="1" d="M4 8.4l2.6 2.6L12 5.6"/></svg>';
export const flechaSVG = d => `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${d}"/></svg>`;
export const FLECHA_IZQ = 'M15 18l-6-6 6-6', FLECHA_DER = 'M9 18l6-6-6-6';
