// Animaciones (solo transform, opacity y filter: el móvil las mueve sin esfuerzo). Rápidas: 150–300 ms por pieza.
// La entrada se ejecuta al abrir una pestaña y cada vez que vuelves a ella (es la transición entre pestañas);
// repintar tras tocar algo nunca la repite. Con «reducir movimiento» activado en el sistema, todo aparece directo.
export const sinMovimiento = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

const ESCALON = 30;     // ms entre una parte y la siguiente (como mucho 8 escalones: lo de abajo no espera más)
const DURACION = 240;   // ms que tarda cada parte en aparecer
const POR_LETRA = 14;   // ms entre letras del título
const LINEA = 300;      // ms que tarda la línea de debajo del título
const CONTEO = 300;     // ms que tardan las cifras en contar hacia arriba

export function entrada(raiz) {
  if (sinMovimiento()) return;
  const piezas = [...raiz.querySelectorAll('.ap')];
  piezas.forEach((p, i) => p.style.setProperty('--i', i));
  // El título empieza cuando entra su bloque; la línea cereza se dibuja cuando acaba la última letra
  const titulo = raiz.querySelector('.titulo-ahora');
  const letras = titulo ? titulo.querySelectorAll('.letra').length : 0;
  const inicioTitulo = titulo ? Math.min(piezas.indexOf(titulo.closest('.ap')), 8) * ESCALON + 40 : 0;
  const finTitulo = inicioTitulo + letras * POR_LETRA + DURACION * 0.6;   // la línea arranca cuando el titular casi ha llegado
  raiz.style.setProperty('--inicio-titulo', inicioTitulo + 'ms');
  raiz.style.setProperty('--fin-titulo', Math.round(finTitulo) + 'ms');
  // Si ya estaba entrando (cambias de pestaña muy rápido), se reinicia desde el principio
  clearTimeout(raiz._finEntrada);
  raiz.classList.remove('entrando');
  void raiz.offsetWidth;
  raiz.classList.add('entrando');
  contarCifras(raiz);
  const total = Math.max(Math.min(piezas.length, 8) * ESCALON + DURACION, finTitulo + LINEA, CONTEO) + 60;
  raiz._finEntrada = setTimeout(() => raiz.classList.remove('entrando'), total);
}

// Cuando el bloque central cambia (tachar, descanso, lo siguiente…), solo él vuelve a entrar:
// el resto de la página se queda quieto.
export function entradaCentro(raiz) {
  if (sinMovimiento()) return;
  const fc = raiz.querySelector('.foco-centro');
  if (!fc) return;
  const letras = fc.querySelectorAll('.letra').length, inicio = 40;
  const fin = inicio + letras * POR_LETRA + DURACION * 0.6;
  fc.style.setProperty('--inicio-titulo', inicio + 'ms');
  fc.style.setProperty('--fin-titulo', Math.round(fin) + 'ms');
  fc.classList.add('entra');
  setTimeout(() => fc.classList.remove('entra'), fin + LINEA + 60);
}

// Las cifras [data-contar] cuentan de 0 a su valor en 300 ms con una curva que frena al final
// (llevan cifras de ancho fijo en CSS, así que el número no baila mientras cuenta)
function contarCifras(raiz) {
  for (const el of raiz.querySelectorAll('[data-contar]')) {
    const meta = Number(el.dataset.contar);
    if (!meta) continue;
    const t0 = performance.now(), texto = n => 'miles' in el.dataset ? n.toLocaleString('en-GB') : n;   // data-miles: «6,707»
    const paso = ahora => {
      if (!el.isConnected) return;
      const t = Math.min(1, (ahora - t0) / CONTEO), suave = 1 - Math.pow(1 - t, 3);
      el.textContent = texto(Math.round(meta * suave));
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
    // Si tendría que quedar muy pequeño, primero se estrecha la letra (Bricolage Grotesque admite anchuras de 75 % a 100 %)
    if (t < 30) { el.style.fontStretch = '80%'; t = Math.floor(base * el.clientWidth / el.scrollWidth * 0.98); }
    el.style.fontSize = Math.max(22, t) + 'px';
  }
  // La letra de los titulares (Bricolage) mide distinto que la de reserva: al terminar de cargar, se vuelve a medir
  if (document.fonts && document.fonts.status !== 'loaded') document.fonts.ready.then(() => ajustarTitulo(raiz));
}
