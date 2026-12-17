// Animaciones de entrada (solo transform, opacity y filter: el móvil las mueve sin esfuerzo).
// Se ejecutan UNA vez al abrir la pestaña. Con «reducir movimiento» activado en el sistema, todo aparece directo.
export const sinMovimiento = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

const ESCALON = 60;     // ms entre una parte y la siguiente
const DURACION = 500;   // ms que tarda cada parte en aparecer
const POR_LETRA = 35;   // ms entre letras del título
const CONTEO = 1100;    // ms que tardan las cifras en contar hacia arriba

export function entrada(raiz) {
  if (sinMovimiento()) return;
  const piezas = [...raiz.querySelectorAll('.ap')];
  piezas.forEach((p, i) => p.style.setProperty('--i', i));
  // El título empieza cuando entra su bloque; la línea cereza se dibuja cuando acaba la última letra
  const titulo = raiz.querySelector('.titulo-ahora');
  const letras = titulo ? titulo.querySelectorAll('.letra').length : 0;
  const inicioTitulo = titulo ? piezas.indexOf(titulo.closest('.ap')) * ESCALON + 120 : 0;
  const finTitulo = inicioTitulo + letras * POR_LETRA + DURACION;
  raiz.style.setProperty('--inicio-titulo', inicioTitulo + 'ms');
  raiz.style.setProperty('--fin-titulo', finTitulo + 'ms');
  raiz.classList.add('entrando');
  contarCifras(raiz);
  const total = Math.max(piezas.length * ESCALON + DURACION, finTitulo + 700, CONTEO) + 200;
  setTimeout(() => raiz.classList.remove('entrando'), total);
}

// Cuando el bloque central cambia (tachar, descanso, lo siguiente…), solo él vuelve a entrar:
// el resto de la página se queda quieto.
export function entradaCentro(raiz) {
  if (sinMovimiento()) return;
  const fc = raiz.querySelector('.foco-centro');
  if (!fc) return;
  const letras = fc.querySelectorAll('.letra').length, inicio = 80;
  const fin = inicio + letras * POR_LETRA + DURACION;
  fc.style.setProperty('--inicio-titulo', inicio + 'ms');
  fc.style.setProperty('--fin-titulo', fin + 'ms');
  fc.classList.add('entra');
  setTimeout(() => fc.classList.remove('entra'), fin + 700);
}

// Las cifras [data-contar] cuentan de 0 a su valor con una curva que frena al final
function contarCifras(raiz) {
  for (const el of raiz.querySelectorAll('[data-contar]')) {
    const meta = Number(el.dataset.contar);
    if (!meta) continue;
    const t0 = performance.now();
    const paso = ahora => {
      if (!el.isConnected) return;
      const t = Math.min(1, (ahora - t0) / CONTEO), suave = 1 - Math.pow(1 - t, 3);
      el.textContent = Math.round(meta * suave);
      if (t < 1) requestAnimationFrame(paso);
    };
    el.textContent = '0';
    requestAnimationFrame(paso);
  }
}

// El título grande no se parte en dos líneas: si no cabe, se reduce la letra hasta que quepa
export function ajustarTitulo(raiz) {
  const el = raiz.querySelector('.titulo-ahora');
  if (!el) return;
  el.style.fontSize = ''; el.style.fontStretch = '';
  const base = parseFloat(getComputedStyle(el).fontSize);
  if (el.scrollWidth > el.clientWidth + 1) {
    let t = Math.floor(base * el.clientWidth / el.scrollWidth * 0.98);
    // Si tendría que quedar muy pequeño, primero se estrecha la letra (Archivo admite anchuras de 62 % a 125 %)
    if (t < 30) { el.style.fontStretch = '100%'; t = Math.floor(base * el.clientWidth / el.scrollWidth * 0.98); }
    el.style.fontSize = Math.max(22, t) + 'px';
  }
  // La letra de los titulares (Archivo) es más ancha que la de reserva: al terminar de cargar, se vuelve a medir
  if (document.fonts && document.fonts.status !== 'loaded') document.fonts.ready.then(() => ajustarTitulo(raiz));
}
