// Pestaña «Progreso»: peso con su media semanal (tabla pesos), sueño y pasos (tabla salud), rachas de las casillas (habitos_dia)
// y una gráfica por ejercicio (vista mejores_series: la mejor serie de cada día). Ningún dato personal aquí.
import { leer, guardar } from './datos.js';
import { hoyISO, sumarDias, lunesDe, deISO, MESES_CORTOS } from './fechas.js';
import { esc, num, abrirFormulario, cabeceraGrande } from './ui.js';
import { paraGanar, nombreCasilla, metaPasos } from './resumen.js';
import { hueco, limpiar, dibujar } from './grafica.js';
import { entrada, ajustarTitulo } from './movimiento.js';
import { pintarCalGym, recargarCalGym } from './calgym.js';

const SEMANAS = 16;   // la gráfica de peso enseña las últimas 16 semanas
let raiz = null, pesos = [], habitos = [], marcas = {}, mejores = [], ejercicio = null, salud = [], pasos = [], ajustes = {};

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
  const porFecha = [...sal].sort((a, b) => a.fecha < b.fecha ? -1 : 1);
  salud = porFecha.filter(s => s.horas_sueno != null);
  pasos = porFecha.filter(s => s.pasos != null).map(s => ({ fecha: s.fecha, n: Number(s.pasos) }));   // filtro propio: hay días con pasos y sin sueño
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
    ${cabeceraGrande('Progress', ult ? `last weight: ${esc(kg(ult.kg))} on ${esc(fechaCorta(ult.fecha))}` : 'no weights logged yet')}
    <section class="tarjeta ap cal-gym" data-calgym aria-label="Gym calendar"></section>
    <div class="rejilla-2">${tarjetaPeso()}${tarjetaRachas()}</div>
    ${tarjetaSueno()}
    ${tarjetaPasos()}
    ${tarjetaEjercicios()}
    <section class="tarjeta ap"><div class="acciones"><button type="button" class="boton peq" id="salir">Sign out</button></div></section>
  </div>`;
  pintarCalGym(raiz.querySelector('[data-calgym]'));
  ajustarTitulo(raiz);
  requestAnimationFrame(() => dibujar(raiz));
}

// ----- Peso: cada pesaje (gris) y la media de cada semana (línea cereza) -----
function mediasSemanales(lista) {
  const grupos = new Map();
  for (const p of lista) { const l = lunesDe(p.fecha); grupos.set(l, [...(grupos.get(l) || []), p.kg]); }
  return [...grupos].map(([l, v]) => ({ x: sumarDias(l, 3), y: v.reduce((s, x) => s + x, 0) / v.length, texto: `average for the week of ${fechaCorta(l)}`, lunes: l }));
}

function tarjetaPeso() {
  const desde = sumarDias(lunesDe(hoyISO()), -7 * (SEMANAS - 1));
  const vistos = pesos.filter(p => p.fecha >= desde), medias = mediasSemanales(vistos);
  const ult = medias[medias.length - 1], antes = medias.length > 4 ? medias[medias.length - 5] : medias[0];
  const cambio = ult && antes && ult !== antes ? ult.y - antes.y : null;
  return `<section class="tarjeta ap">
    <div class="tarjeta-cab"><h2>Weight</h2><button type="button" class="boton peq" data-acc="peso">Log weight</button></div>
    ${vistos.length ? `
      <p class="cifra-semana">${num(ult.y, 1)}<span class="tenue"> kg</span></p>
      <p class="etiqueta">this week's average${cambio !== null ? ` · ${cambio > 0 ? '+' : ''}${num(cambio, 1)} kg since the week of ${fechaCorta(antes.lunes)}` : ''}</p>
      ${hueco('prog', { puntos: vistos.map(p => ({ x: p.fecha, y: p.kg })), linea: medias, formato: v => num(v, 1), alto: 200, etiqueta: `Weight over the last ${SEMANAS} weeks` })}
      <div class="leyenda"><span><i class="l-dato"></i>Each weigh-in</span><span><i class="l-linea"></i>Weekly average</span></div>
      <details><summary>Show the data</summary><table class="tabla"><thead><tr><th>Day</th><th>Weight</th></tr></thead>
        <tbody>${[...vistos].reverse().slice(0, 21).map(p => `<tr><td>${fechaCorta(p.fecha)}</td><td>${kg(p.kg)}</td></tr>`).join('')}</tbody></table></details>`
      : '<p class="vacio">No weights yet. Log the first one and the chart with weekly averages will show here.</p>'}
  </section>`;
}

// ----- Sueño de las últimas 30 noches (lo manda el atajo del iPhone cada mañana) -----
const horasTexto = h => { const m = Math.round(Number(h) * 60); return `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, '0')}`; };
function tarjetaSueno() {
  if (!salud.length) return `<section class="tarjeta ap"><div class="tarjeta-cab"><h2>Sleep</h2></div>
    <p class="vacio">When the iPhone shortcut sends your sleep each morning, your last 30 nights will show here.</p></section>`;
  const ult7 = salud.slice(-7), media = ult7.reduce((s, x) => s + Number(x.horas_sueno), 0) / ult7.length;
  const completos = salud.filter(s => Number(s.horas_sueno) >= 7).length;
  return `<section class="tarjeta ap">
    <div class="tarjeta-cab"><h2>Sleep</h2><span class="etiqueta">${completos} of ${salud.length} nights with 7 h or more</span></div>
    <p class="cifra-semana">${horasTexto(media)}</p>
    <p class="etiqueta">average of the last ${ult7.length} nights</p>
    ${hueco('prog', { linea: salud.map(s => ({ x: s.fecha, y: Number(s.horas_sueno), texto: `night before ${fechaCorta(s.fecha)}` })), formato: v => num(v, 1) + ' h', alto: 180, etiqueta: 'Hours of sleep over the last 30 nights' })}
  </section>`;
}

// ----- Pasos de los últimos 30 días, con la meta a trazos -----
// Hoy sale en la gráfica, pero como está a medias no entra en la media, y en «X of N» solo si ya llegó a la meta
function tarjetaPasos() {
  if (!pasos.length) return `<section class="tarjeta ap tarjeta-pasos"><div class="tarjeta-cab"><h2>Steps</h2></div>
    <p class="vacio">When the iPhone shortcut sends your steps, your last 30 days will show here.</p></section>`;
  const meta = metaPasos(ajustes), hoy = hoyISO();
  const ult7 = pasos.filter(p => p.fecha < hoy && p.fecha >= sumarDias(hoy, -7));
  const media = ult7.length ? ult7.reduce((s, p) => s + p.n, 0) / ult7.length : null;
  const cuentan = pasos.filter(p => p.fecha < hoy || p.n >= meta), llegan = cuentan.filter(p => p.n >= meta).length;
  return `<section class="tarjeta ap tarjeta-pasos">
    <div class="tarjeta-cab"><h2>Steps</h2><span class="etiqueta">${llegan} of ${cuentan.length} ${cuentan.length === 1 ? 'day' : 'days'} with ${num(meta)} or more</span></div>
    <p class="cifra-semana">${media == null ? '—' : num(media)}</p>
    <p class="etiqueta">7-day average${ult7.length && ult7.length < 7 ? ` (${ult7.length} ${ult7.length === 1 ? 'day' : 'days'} with data)` : ''}</p>
    ${hueco('prog', { linea: pasos.map(p => ({ x: p.fecha, y: p.n, texto: fechaCorta(p.fecha) + (p.fecha === hoy ? ' (so far)' : '') })), meta, formato: v => num(v), alto: 180, etiqueta: `Steps per day over the last 30 days, with the target at ${num(meta)}` })}
    <div class="leyenda"><span><i class="l-linea"></i>Steps per day</span><span><i class="l-meta"></i>Target ${num(meta)}</span></div>
  </section>`;
}

// ----- Rachas de las casillas -----
function tarjetaRachas() {
  if (!habitos.length) return '<section class="tarjeta ap"><h2>Streaks</h2><p class="vacio">No checkboxes yet.</p></section>';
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
    <div class="tarjeta-cab"><h2>Streaks</h2><span class="etiqueta">you win the day with ${need} of ${habitos.length}</span></div>
    <div class="cifras-3">
      <div><p class="cifra-num"><span data-contar="${actual}">${actual}</span></p><p class="etiqueta">day streak</p></div>
      <div><p class="cifra-num"><span data-contar="${mejor}">${mejor}</span></p><p class="etiqueta">best</p></div>
      <div><p class="cifra-num"><span data-contar="${ganados30}">${ganados30}</span><span class="tenue">/30</span></p><p class="etiqueta">won in 30 days</p></div>
    </div>
    <ul class="areas-barras">${habitos.map(h => {
      const n = ult30.filter(f => marcas[f]?.[h.id] === true).length, rh = rachaDe(f => marcas[f]?.[h.id] === true);
      return `<li><span>${esc(nombreCasilla(h, hoyISO(), ajustes))}</span><div class="barra" aria-hidden="true"><i style="--p:${(n / 30).toFixed(3)}"></i></div><span class="etiqueta">${n}/30${rh > 1 ? ` · streak ${rh}` : ''}</span></li>`;
    }).join('')}</ul>
  </section>`;
}

// ----- Ejercicios (entrenos de Hevy): la mejor serie de cada día, como 1RM estimado (kg × (1 + reps / 30)) -----
function tarjetaEjercicios() {
  const porEj = new Map();
  for (const m of mejores) {
    const l = porEj.get(m.ejercicio) || [];
    l.push({ x: m.fecha, y: Number(m.e1rm), texto: `${fechaCorta(m.fecha)}: up to ${num(m.kg_max, 2)} kg` });
    porEj.set(m.ejercicio, l);
  }
  // Por defecto, el ejercicio con más días apuntados
  const masDias = [...porEj].sort((a, b) => b[1].length - a[1].length)[0]?.[0];
  const nombres = [...porEj.keys()].sort((a, b) => a.localeCompare(b, 'es'));
  if (!nombres.length) return `<section class="tarjeta ap"><div class="tarjeta-cab"><h2>Exercises</h2></div>
    <p class="vacio">A chart for each exercise will show here once you log gym workouts.</p></section>`;
  if (!porEj.has(ejercicio)) ejercicio = masDias;
  const datos = porEj.get(ejercicio);
  return `<section class="tarjeta ap">
    <div class="tarjeta-cab"><h2>Exercises</h2>
      <select id="elige-ej" class="selector" aria-label="Exercise">${nombres.map(n => `<option${n === ejercicio ? ' selected' : ''}>${esc(n)}</option>`).join('')}</select></div>
    <p class="etiqueta">best set of each day, as estimated one-rep max</p>
    ${hueco('prog', { linea: datos, formato: v => num(v, 0), alto: 200, etiqueta: `${ejercicio} over time` })}
  </section>`;
}

// ---------- Acciones ----------
function alHacerClic(e) {
  const el = e.target.closest('button[data-acc]');
  if (el?.dataset.acc !== 'peso') return;
  abrirFormulario({
    titulo: 'Log weight',
    campos: [
      { nombre: 'fecha', etiqueta: 'Day', tipo: 'date', valor: hoyISO(), obligatorio: true },
      { nombre: 'kg', etiqueta: 'Kilos (for example 72.4)', tipo: 'number', obligatorio: true },
    ],
    alGuardar: v => {
      if (v.kg == null || v.kg < 30 || v.kg > 250) { alert('Enter a weight between 30 and 250 kilos.'); return; }
      const fila = { fecha: v.fecha, kg: v.kg };
      pesos = [...pesos.filter(p => p.fecha !== v.fecha), fila].sort((a, b) => a.fecha < b.fecha ? -1 : 1);
      guardar('pesos', fila);
      pintar();
    },
  });
}
