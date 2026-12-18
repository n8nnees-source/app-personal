// Fechas de la app. Regla clave: el día cambia a las 5:00 de la mañana,
// así que si te acuestas tarde sigues en el mismo día.
const HORA_CORTE = 5;
// La interfaz va en inglés (británico: «Thursday 17 December»); los nombres del código siguen en español
export const MESES = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
export const MESES_CORTOS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
export const DIAS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
export const DIAS_PLURAL = ['Mondays', 'Tuesdays', 'Wednesdays', 'Thursdays', 'Fridays', 'Saturdays', 'Sundays']; // «on Sundays»

const dos = n => String(n).padStart(2, '0');

// Date → "2026-12-13" (con la hora local, no la de Greenwich)
export const aISO = d => `${d.getFullYear()}-${dos(d.getMonth() + 1)}-${dos(d.getDate())}`;

// "2026-12-13" → Date a mediodía (el mediodía evita líos con el cambio de hora)
export const deISO = s => new Date(`${s}T12:00:00`);

// Fecha del día «lógico»: hoyISO() es hoy, hoyISO(1) ayer…
export function hoyISO(diasAtras = 0) {
  const d = new Date(Date.now() - HORA_CORTE * 3600e3);
  d.setDate(d.getDate() - diasAtras);
  return aISO(d);
}

export function sumarDias(iso, n) {
  const d = deISO(iso);
  d.setDate(d.getDate() + n);
  return aISO(d);
}

// 1 = lunes … 7 = domingo (igual que isodow en PostgreSQL)
export const diaSemana = iso => ((deISO(iso).getDay() + 6) % 7) + 1;

export const lunesDe = iso => sumarDias(iso, 1 - diaSemana(iso));

// "10:30" → minutos desde medianoche; de 00:00 a 04:59 cuenta como el final del día
export function minutos(hhmm) {
  const [h, m] = String(hhmm || '').split(':').map(Number);
  if (!Number.isFinite(h)) return 9999; // «Al volver» y similares, al final
  const t = h * 60 + (m || 0);
  return t < HORA_CORTE * 60 ? t + 1440 : t;
}

export function minutosAhora() {
  const d = new Date();
  const t = d.getHours() * 60 + d.getMinutes();
  return t < HORA_CORTE * 60 ? t + 1440 : t;
}

// "2026-12-13" → { dia: "Sunday", num: 13, mes: "December" }
export function partes(iso) {
  const d = deISO(iso);
  return { dia: DIAS[diaSemana(iso) - 1], num: d.getDate(), mes: MESES[d.getMonth()] };
}
