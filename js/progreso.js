// Pestaña «Progreso»: peso con su media semanal (tabla pesos), sueño (tabla salud), rachas de las casillas (habitos_dia)
// y una gráfica por ejercicio (vista mejores_series: la mejor serie de cada día). Ningún dato personal aquí.
import { leer, guardar } from './datos.js';
import { hoyISO, sumarDias, lunesDe, deISO, MESES_CORTOS } from './fechas.js';
import { esc, num, abrirFormulario, cabeceraGrande } from './ui.js';
import { paraGanar, nombreCasilla } from './resumen.js';
import { hueco, limpiar, dibujar } from './grafica.js';
import { entrada, ajustarTitulo } from './movimiento.js';
import { pintarCalGym, recargarCalGym } from './calgym.js';

const SEMANAS = 16;   // la gráfica de peso enseña las últimas 16 semanas
let raiz = null, pesos = [], habitos = [], marcas = {}, mejores = [], ejercicio = null, salud = [], ajustes = {};

export async function montar(el) {
  raiz = el;
  raiz.addEventListener('click', alHacerClic);
  raiz.addEventListener('change', e => { if (e.target.id === 'elige-ej') { ejercicio = e.target.value; pintar(); } });
  addEventListener('resize', () => { if (!raiz.hidden) { ajustarTitulo(raiz); dibujar(raiz); } });
  await refrescar();
  entrada(raiz);
}

export async function refrescar() {
  if (!raiz) return;
  const hoy = hoyISO();
  recargarCalGym();   // el calendario del gimnasio se pinta solo cuando llegan sus datos
  const [ps, hab, hd, mej, sal, aj] = await Promise.all([
    leer('pesos', { orden: 'fecha' }),
    leer('habitos', { orden: 'orden' }),
    leer('habitos_dia', { filtro: q => q.gte('fecha', sumarDias(hoy, -400)), cache: 'habitos_dia' }),
    leer('mejores_series', { filtro: q => q.gte('fecha', sumarDias(hoy, -400)), orden: 'fecha' }),
    leer('salud', { filtro: q => q.gte('fecha', sumarDias(hoy, -29)), cache: 'salud:30' }),
    leer('ajustes'),
  ]);
  pesos = ps.map(p => ({ fecha: p.fecha, kg: Number(p.kg) })).sort((a, b) => a.fecha < b.fecha ? -1 : 1);
  habitos = hab.filter(h => h.activo !== false);
  marcas = Object.fromEntries(hd.map(f => [f.fecha, f.marcadas || {}]));
  mejores = mej;
  ajustes = aj[0]?.datos ?? {};
  salud = sal.filter(s => s.horas_sueno != null).sort((a, b) => a.fecha < b.fecha ? -1 : 1);
  pintar();
}

const fechaCorta = iso => { const d = deISO(iso); return `${d.getDate()} ${MESES_CORTOS[d.getMonth()]}`; };
const kg = v => `${num(v, 1)} kg`;

// ---------- Pintar ----------
function pintar() {
  raiz.classList.remove('entrando');
  limpiar('prog');
  const ult = pesos[pesos.length - 1];
  raiz.innerHTML = `<div class="pagina">
    ${cabeceraGrande('Progreso', ult ? `último peso: ${esc(kg(ult.kg))} el ${esc(fechaCorta(ult.fecha))}` : 'aún no hay pesos apuntados')}
    <section class="tarjeta ap cal-gym" data-calgym aria-label="Calendario del gimnasio"></section>
    <div class="rejilla-2">${tarjetaPeso()}${tarjetaRachas()}</div>
    ${tarjetaSueno()}
    ${tarjetaEjercicios()}
    <section class="tarjeta ap"><div class="acciones"><button type="button" class="boton peq" id="salir">Cerrar sesión</button></div></section>
  </div>`;
  pintarCalGym(raiz.querySelector('[data-calgym]'));
  ajustarTitulo(raiz);
  requestAnimationFrame(() => dibujar(raiz));
}

// ----- Peso: cada pesaje (gris) y la media de cada semana (línea cereza) -----
function mediasSemanales(lista) {
  const grupos = new Map();
  for (const p of lista) { const l = lunesDe(p.fecha); grupos.set(l, [...(grupos.get(l) || []), p.kg]); }
  return [...grupos].map(([l, v]) => ({ x: sumarDias(l, 3), y: v.reduce((s, x) => s + x, 0) / v.length, texto: `media de la semana del ${fechaCorta(l)}`, lunes: l }));
}

function tarjetaPeso() {
  const desde = sumarDias(lunesDe(hoyISO()), -7 * (SEMANAS - 1));
  const vistos = pesos.filter(p => p.fecha >= desde), medias = mediasSemanales(vistos);
  const ult = medias[medias.length - 1], antes = medias.length > 4 ? medias[medias.length - 5] : medias[0];
  const cambio = ult && antes && ult !== antes ? ult.y - antes.y : null;
  return `<section class="tarjeta ap">
    <div class="tarjeta-cab"><h2>Peso</h2><button type="button" class="boton peq" data-acc="peso">Apuntar peso</button></div>
    ${vistos.length ? `
      <p class="cifra-semana">${num(ult.y, 1)}<span class="tenue"> kg</span></p>
      <p class="etiqueta">media de esta semana${cambio !== null ? ` · ${cambio > 0 ? '+' : ''}${num(cambio, 1)} kg desde la semana del ${fechaCorta(antes.lunes)}` : ''}</p>
      ${hueco('prog', { puntos: vistos.map(p => ({ x: p.fecha, y: p.kg })), linea: medias, formato: v => num(v, 1), alto: 200, etiqueta: `Peso de las últimas ${SEMANAS} semanas` })}
      <div class="leyenda"><span><i class="l-dato"></i>Cada pesaje</span><span><i class="l-linea"></i>Media semanal</span></div>
      <details><summary>Ver los datos</summary><table class="tabla"><thead><tr><th>Día</th><th>Peso</th></tr></thead>
        <tbody>${[...vistos].reverse().slice(0, 21).map(p => `<tr><td>${fechaCorta(p.fecha)}</td><td>${kg(p.kg)}</td></tr>`).join('')}</tbody></table></details>`
      : '<p class="vacio">Aún no hay pesos. Apunta el primero y aquí saldrá la gráfica con la media de cada semana.</p>'}
  </section>`;
}

// ----- Sueño de las últimas 30 noches (lo manda el atajo del iPhone cada mañana) -----
const horasTexto = h => { const m = Math.round(Number(h) * 60); return `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, '0')}`; };
function tarjetaSueno() {
  if (!salud.length) return `<section class="tarjeta ap"><div class="tarjeta-cab"><h2>Sueño</h2></div>
    <p class="vacio">Cuando el atajo del iPhone mande tu sueño cada mañana, aquí saldrán tus últimas 30 noches.</p></section>`;
  const ult7 = salud.slice(-7), media = ult7.reduce((s, x) => s + Number(x.horas_sueno), 0) / ult7.length;
  const completos = salud.filter(s => Number(s.horas_sueno) >= 7).length;
  return `<section class="tarjeta ap">
    <div class="tarjeta-cab"><h2>Sueño</h2><span class="etiqueta">${completos} de ${salud.length} noches con 7 h o más</span></div>
    <p class="cifra-semana">${horasTexto(media)}</p>
    <p class="etiqueta">media de las últimas ${ult7.length} noches</p>
    ${hueco('prog', { linea: salud.map(s => ({ x: s.fecha, y: Number(s.horas_sueno), texto: `noche antes del ${fechaCorta(s.fecha)}` })), formato: v => num(v, 1) + ' h', alto: 180, etiqueta: 'Horas de sueño de las últimas 30 noches' })}
  </section>`;
}

// ----- Rachas de las casillas -----
function tarjetaRachas() {
  if (!habitos.length) return '<section class="tarjeta ap"><h2>Rachas</h2><p class="vacio">Aún no hay casillas.</p></section>';
  const hoy = hoyISO(), need = paraGanar(habitos.length);
  const ganado = f => habitos.filter(h => marcas[f]?.[h.id] === true).length >= need;
  // Racha actual: días seguidos ganados hasta hoy (si hoy aún no está ganado, cuenta hasta ayer)
  const rachaDe = cumple => { let i = cumple(hoy) ? 0 : 1, r = 0; while (cumple(sumarDias(hoy, -i))) { r++; i++; } return r; };
  const actual = rachaDe(ganado);
  const fechas = Object.keys(marcas).sort();
  let mejor = 0, r = 0;
  if (fechas.length) for (let f = fechas[0]; f <= hoy; f = sumarDias(f, 1)) { r = ganado(f) ? r + 1 : 0; mejor = Math.max(mejor, r); }
  const ult30 = Array.from({ length: 30 }, (_, i) => sumarDias(hoy, -i));
  const ganados30 = ult30.filter(ganado).length;
  return `<section class="tarjeta ap">
    <div class="tarjeta-cab"><h2>Rachas</h2><span class="etiqueta">se gana el día con ${need} de ${habitos.length}</span></div>
    <div class="cifras-3">
      <div><p class="cifra-num"><span data-contar="${actual}">${actual}</span></p><p class="etiqueta">${actual === 1 ? 'día' : 'días'} de racha</p></div>
      <div><p class="cifra-num"><span data-contar="${mejor}">${mejor}</span></p><p class="etiqueta">la mejor</p></div>
      <div><p class="cifra-num"><span data-contar="${ganados30}">${ganados30}</span><span class="tenue">/30</span></p><p class="etiqueta">ganados en 30 días</p></div>
    </div>
    <ul class="areas-barras">${habitos.map(h => {
      const n = ult30.filter(f => marcas[f]?.[h.id] === true).length, rh = rachaDe(f => marcas[f]?.[h.id] === true);
      return `<li><span>${esc(nombreCasilla(h, hoyISO(), ajustes))}</span><div class="barra" aria-hidden="true"><i style="--p:${(n / 30).toFixed(3)}"></i></div><span class="etiqueta">${n}/30${rh > 1 ? ` · racha ${rh}` : ''}</span></li>`;
    }).join('')}</ul>
  </section>`;
}

// ----- Ejercicios (entrenos de Hevy): la mejor serie de cada día, como 1RM estimado (kg × (1 + reps / 30)) -----
function tarjetaEjercicios() {
  const porEj = new Map();
  for (const m of mejores) {
    const l = porEj.get(m.ejercicio) || [];
    l.push({ x: m.fecha, y: Number(m.e1rm), texto: `${fechaCorta(m.fecha)}: hasta ${num(m.kg_max, 2)} kg` });
    porEj.set(m.ejercicio, l);
  }
  // Por defecto, el ejercicio con más días apuntados
  const masDias = [...porEj].sort((a, b) => b[1].length - a[1].length)[0]?.[0];
  const nombres = [...porEj.keys()].sort((a, b) => a.localeCompare(b, 'es'));
  if (!nombres.length) return `<section class="tarjeta ap"><div class="tarjeta-cab"><h2>Ejercicios</h2></div>
    <p class="vacio">Aquí saldrá una gráfica por ejercicio cuando apuntes entrenos en el gimnasio.</p></section>`;
  if (!porEj.has(ejercicio)) ejercicio = masDias;
  const datos = porEj.get(ejercicio);
  return `<section class="tarjeta ap">
    <div class="tarjeta-cab"><h2>Ejercicios</h2>
      <select id="elige-ej" class="selector" aria-label="Ejercicio">${nombres.map(n => `<option${n === ejercicio ? ' selected' : ''}>${esc(n)}</option>`).join('')}</select></div>
    <p class="etiqueta">mejor serie de cada día, como peso máximo estimado para 1 repetición</p>
    ${hueco('prog', { linea: datos, formato: v => num(v, 0), alto: 200, etiqueta: `Evolución de ${ejercicio}` })}
  </section>`;
}

// ---------- Acciones ----------
function alHacerClic(e) {
  const el = e.target.closest('button[data-acc]');
  if (el?.dataset.acc !== 'peso') return;
  abrirFormulario({
    titulo: 'Apuntar peso',
    campos: [
      { nombre: 'fecha', etiqueta: 'Día', tipo: 'date', valor: hoyISO(), obligatorio: true },
      { nombre: 'kg', etiqueta: 'Kilos (por ejemplo 72,4)', tipo: 'number', obligatorio: true },
    ],
    alGuardar: v => {
      if (v.kg == null || v.kg < 30 || v.kg > 250) { alert('Escribe un peso entre 30 y 250 kilos.'); return; }
      const fila = { fecha: v.fecha, kg: v.kg };
      pesos = [...pesos.filter(p => p.fecha !== v.fecha), fila].sort((a, b) => a.fecha < b.fecha ? -1 : 1);
      guardar('pesos', fila);
      pintar();
    },
  });
}
