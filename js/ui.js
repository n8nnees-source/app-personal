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
