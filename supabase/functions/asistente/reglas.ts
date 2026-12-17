// Reglas fijas del asistente que NO dependen del modelo: las aplica el servidor siempre.
// Sin dependencias, para poder probarlas fuera de Supabase (Node con --experimental-strip-types).
// - Lo tachado (hecho o «no lo voy a hacer») no se destacha ni cambia: mismo id, misma hora, mismo texto.
// - Los rezos (Fajr, Dhuhr, Asr, Maghrib, Isha) se quedan a su hora (la de la tabla rezos si la hay).
// - Cada comida lleva cantidades (algún número en el texto), kcal y proteína.
// - Borrar algo, o más de 5 cambios de golpe, necesita que el usuario lo haya confirmado.
// - Una comida se cambia entera: bloque (título y detalles) y su entrada de «Comidas de hoy» (texto, kcal, proteína).
// - Si un bloque se mueve, los siguientes que se pisen se empujan detrás (lo tachado y los rezos no se mueven).

export const TIPOS = ["estudio", "comida", "rezo", "tu", "negocio"];
export const HORA = /^([01]\d|2[0-3]):[0-5]\d$/;
export const REZOS = ["fajr", "dhuhr", "asr", "maghrib", "isha"];
export const MAX_CAMBIOS = 5;

// El día cambia a las 5:00: de 00:00 a 04:59 va al final
export const minutos = (h: string) => { const [a, b] = String(h).split(":").map(Number); return (a < 5 ? a + 24 : a) * 60 + b; };
export const plano = (t: unknown) => String(t ?? "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").trim();
const dos = (n: number) => String(n).padStart(2, "0");
const aHora = (m: number) => `${dos(Math.floor(m / 60) % 24)}:${dos(m % 60)}`;
// «9:5», «9.30» o «09:30:00» → «09:30»; si no es una hora, null
export function hora(v: unknown): string | null {
  const m = String(v ?? "").trim().match(/^(\d{1,2})[:.h](\d{2})/);
  if (!m) return null;
  const h = `${dos(Number(m[1]))}:${m[2]}`;
  return HORA.test(h) ? h : null;
}

// ¿El mensaje del usuario confirma lo que se le ha preguntado?
export const esConfirmacion = (texto: string) =>
  /^(si|sip|vale|ok|okay|confirmo|confirmado|adelante|hazlo|dale|de acuerdo|perfecto|claro|venga|correcto|eso es)\b/.test(plano(texto).replace(/^[¡!¿\s]+/, ""));

type Fila = Record<string, unknown> & { id: string; hora: string };
export type Revision = {
  ok: boolean; error?: string;
  bloques?: Fila[]; comidas?: Fila[];
  tachar: string[];            // ids que hay que marcar como hechos (lo que dice que ya ha hecho o comido)
  repuestos: string[];         // tachados que el modelo había quitado o cambiado: se reponen tal cual
  rezosFijados: string[];      // rezos devueltos a su hora
  empujados: string[];         // bloques que se han movido solos para no pisarse
  cambios: { anadidos: number; quitados: number; cambiados: number };
};

const CAMPOS_BLOQUE = ["hora", "hasta", "tipo", "titulo", "detalles", "motivo"];
const CAMPOS_COMIDA = ["hora", "titulo", "texto", "kcal", "proteina"];
// «Sin detalles», null y una lista vacía cuentan igual
const norm = (v: unknown) => (v == null || v === "" || (Array.isArray(v) && !v.length) ? null : v);
const igual = (a: Fila, b: Fila, campos: string[]) => campos.every((c) => JSON.stringify(norm(a[c])) === JSON.stringify(norm(b[c])));

// Revisa una lista nueva (bloques o comidas) frente a la de antes
function revisarLista(
  antes: Fila[], nueva: unknown[], hechos: Record<string, unknown>, prefijo: "b" | "c", otrosIds: Set<string>,
  horasRezo: Record<string, string> | null, r: Revision,
): { lista: Fila[]; errores: string[] } {
  const esBloque = prefijo === "b";
  const resuelto = (id: string) => hechos[id] === true || hechos[id] === "saltado";
  const porId = new Map(antes.map((x) => [x.id, x]));
  const usados = new Set<string>(otrosIds);
  let n = antes.length + otrosIds.size;
  const nuevoId = () => { let id; do id = `${prefijo}${++n}`; while (usados.has(id) || porId.has(id)); return id; };
  const lista: Fila[] = [], errores: string[] = [];
  for (const x0 of nueva) {
    if (!x0 || typeof x0 !== "object") continue;
    const x = x0 as Record<string, unknown>;
    let id = String(x.id ?? "").trim();
    if (!id || usados.has(id)) id = nuevoId();
    usados.add(id);
    const viejo = porId.get(id);
    if (viejo && resuelto(id)) { lista.push(viejo); continue; }   // lo tachado, tal cual (se cuenta abajo si cambiaba algo)
    if (viejo && igual(x as Fila, viejo, esBloque ? CAMPOS_BLOQUE : CAMPOS_COMIDA)) {   // sin cambios: tal cual, sin revisarlo
      if (x.hecha === true) r.tachar.push(id);
      lista.push(viejo); continue;
    }
    const h = hora(x.hora);
    const titulo = String(x.titulo ?? "").trim().slice(0, 140);
    if (!h || !titulo) { errores.push(`«${titulo || id}»: falta la hora (HH:MM) o el título`); continue; }
    const fila: Fila = { ...(viejo ?? {}), id, hora: h };
    if (esBloque) {
      fila.titulo = titulo;
      fila.hasta = hora(x.hasta);
      fila.tipo = TIPOS.includes(String(x.tipo)) ? x.tipo : (viejo?.tipo ?? "tu");
      fila.detalles = Array.isArray(x.detalles) ? x.detalles.map(String).filter(Boolean).slice(0, 12) : (viejo?.detalles ?? []);
      fila.motivo = String(x.motivo ?? "").trim() || null;
    } else {
      const texto = String(x.texto ?? "").trim(), kcal = Number(x.kcal), proteina = Number(x.proteina);
      if (!/\d/.test(texto) || !(kcal > 0) || !(proteina >= 0)) {
        errores.push(`«${titulo}»: cada comida necesita cantidades exactas en el texto (gramos o unidades), kcal y proteína`);
        continue;
      }
      Object.assign(fila, { titulo, texto: texto.slice(0, 600), kcal: Math.round(kcal), proteina: Math.round(proteina) });
    }
    if (x.hecha === true) r.tachar.push(id);
    lista.push(fila);
  }
  // Lo tachado que no ha vuelto, o que volvía cambiado, se repone
  for (const v of antes) {
    if (!resuelto(v.id)) continue;
    const ahi = nueva.find((x) => x && typeof x === "object" && (x as Fila).id === v.id) as Fila | undefined;
    if (!lista.some((x) => x.id === v.id)) lista.push(v);
    if (!ahi || !igual(ahi, v, esBloque ? ["hora", "titulo"] : ["hora", "titulo"])) r.repuestos.push(v.id);
  }
  // Rezos a su hora
  if (esBloque) {
    for (let i = 0; i < lista.length; i++) {
      const b = lista[i];
      if (b.tipo !== "rezo" || resuelto(b.id)) continue;
      const nombre = REZOS.find((z) => new RegExp(`\\b${z}\\b`, "i").test(String(b.titulo)));
      // Un rezo que ya estaba se queda a su hora; uno nuevo coge la de la tabla rezos
      const viejo = porId.get(b.id);
      const fija = viejo ? viejo.hora : (nombre && horasRezo?.[nombre] ? hora(horasRezo[nombre]) : null);
      if (fija && fija !== b.hora) {
        const dur = b.hasta ? minutos(String(b.hasta)) - minutos(b.hora) : null;
        lista[i] = { ...b, hora: fija, hasta: dur != null && dur > 0 ? aHora(minutos(fija) + dur) : b.hasta };
        r.rezosFijados.push(String(b.titulo));
      }
    }
  }
  // Contar cambios frente a antes
  const campos = esBloque ? CAMPOS_BLOQUE : CAMPOS_COMIDA;
  for (const x of lista) {
    const v = porId.get(x.id);
    if (!v) r.cambios.anadidos++;
    else if (!resuelto(x.id) && !igual(x, v, campos)) r.cambios.cambiados++;
  }
  r.cambios.quitados += antes.filter((v) => !lista.some((x) => x.id === v.id)).length;
  lista.sort((a, b) => minutos(a.hora) - minutos(b.hora));
  return { lista, errores };
}

// Revisa el día que propone el modelo. bloques/comidas undefined = no se tocan.
export function revisarDia(
  antes: { bloques: Fila[]; comidas: Fila[]; hechos: Record<string, unknown> },
  nuevo: { bloques?: unknown[]; comidas?: unknown[] },
  horasRezo: Record<string, string> | null,
  confirmado: boolean,
  yaHechos = 0,   // cambios ya guardados antes en este mismo mensaje
): Revision {
  const r: Revision = { ok: true, tachar: [], repuestos: [], rezosFijados: [], empujados: [], cambios: { anadidos: 0, quitados: 0, cambiados: 0 } };
  const errores: string[] = [];
  const idsB = new Set(antes.bloques.map((b) => b.id)), idsC = new Set(antes.comidas.map((c) => c.id));
  if (Array.isArray(nuevo.bloques)) {
    const x = revisarLista(antes.bloques, nuevo.bloques, antes.hechos, "b", idsC, horasRezo, r);
    r.bloques = x.lista; errores.push(...x.errores);
  }
  if (Array.isArray(nuevo.comidas)) {
    const x = revisarLista(antes.comidas, nuevo.comidas, antes.hechos, "c", new Set([...idsB, ...(r.bloques ?? []).map((b) => b.id)]), null, r);
    r.comidas = x.lista; errores.push(...x.errores);
  }
  if (r.bloques && !errores.length) {
    const horasViejas = new Map(antes.bloques.map((b) => [b.id, b.hora]));
    const movidos = empujar(antes.bloques, r.bloques, antes.hechos);
    r.empujados = movidos;
    // Las comidas cuyo bloque se ha movido van con él (si no están tachadas ni las ha cambiado ya)
    for (const id of r.bloques.filter((b) => b.tipo === "comida" && horasViejas.has(b.id) && horasViejas.get(b.id) !== b.hora).map((b) => b.id)) {
      const b = r.bloques.find((x) => x.id === id)!;
      const c = pareja(horasViejas.get(id)!, antes.comidas);
      if (!c || antes.hechos[c.id] === true || antes.hechos[c.id] === "saltado") continue;
      const lista = r.comidas ?? antes.comidas.map((x) => ({ ...x }));
      const i = lista.findIndex((x) => x.id === c.id);
      if (i >= 0 && lista[i].hora === c.hora) { lista[i] = { ...lista[i], hora: b.hora }; r.comidas = lista; r.cambios.cambiados++; }
    }
    r.cambios.cambiados += movidos.length;
  }
  if (!errores.length) errores.push(...comidasCompletas(antes, r));
  if (errores.length) return { ...r, ok: false, error: `No guardado. ${errores.join("; ")}.` };
  const total = r.cambios.anadidos + r.cambios.quitados + r.cambios.cambiados + yaHechos;
  if (!confirmado && (r.cambios.quitados > 0 || total > MAX_CAMBIOS)) {
    return {
      ...r, ok: false,
      error: `No guardado: son ${total} cambios${r.cambios.quitados ? ` y se quitan ${r.cambios.quitados}` : ""}. ` +
        "Antes de borrar algo o de cambiar más de 5 cosas, cuéntale al usuario en una o dos líneas qué vas a hacer y pregúntale si lo hago. " +
        "Cuando diga que sí, repite esta misma llamada.",
    };
  }
  return r;
}

// ---------- Mover lo siguiente ----------
const fin = (b: Fila) => (b.hasta ? minutos(String(b.hasta)) : minutos(b.hora));
// Si un bloque ha cambiado de hora (o es nuevo) y pisa a los de después, estos se empujan detrás conservando su duración.
// Lo tachado y los rezos no se mueven nunca (y no empujan). Devuelve los ids empujados. Cambia «lista» en su sitio.
export function empujar(antes: Fila[], lista: Fila[], hechos: Record<string, unknown>): string[] {
  const viejo = new Map(antes.map((b) => [b.id, b]));
  const fijo = (b: Fila) => hechos[b.id] === true || hechos[b.id] === "saltado" || b.tipo === "rezo";
  const movido = (b: Fila) => { const v = viejo.get(b.id); return !v || v.hora !== b.hora || (v.hasta ?? null) !== (b.hasta ?? null); };
  lista.sort((a, b) => minutos(a.hora) - minutos(b.hora));
  const empujados: string[] = [];
  let tope = -1, activo = false;
  for (let i = 0; i < lista.length; i++) {
    const b = lista[i];
    if (fijo(b)) continue;
    if (movido(b) && !empujados.includes(b.id)) { activo = true; tope = Math.max(tope, fin(b)); continue; }
    if (activo && minutos(b.hora) < tope) {
      const dur = b.hasta ? fin(b) - minutos(b.hora) : null;
      lista[i] = { ...b, hora: aHora(tope), hasta: dur != null && dur > 0 ? aHora(tope + dur) : b.hasta ?? null };
      empujados.push(b.id);
    }
    tope = Math.max(tope, fin(lista[i]));
  }
  lista.sort((a, b) => minutos(a.hora) - minutos(b.hora));
  return empujados;
}

// ---------- Comidas completas ----------
// La comida de «Comidas de hoy» que va con un bloque: la de su misma hora o, si no, la más cercana a menos de 45 min
export function pareja(h: string, comidas: Fila[]): Fila | undefined {
  let mejor: Fila | undefined, dist = 46;
  for (const c of comidas) { const d = Math.abs(minutos(c.hora) - minutos(h)); if (d < dist) { dist = d; mejor = c; } }
  return mejor;
}
// Al cambiar lo que se come: bloque (título + detalles) y entrada de «Comidas de hoy» van juntos
function comidasCompletas(antes: { bloques: Fila[]; comidas: Fila[]; hechos: Record<string, unknown> }, r: Revision): string[] {
  const errores: string[] = [];
  const vB = new Map(antes.bloques.map((b) => [b.id, b])), vC = new Map(antes.comidas.map((c) => [c.id, c]));
  const comidas = r.comidas ?? antes.comidas;
  const comidaCambiada = (c: Fila | undefined) => !!c && (!vC.has(c.id) || !igual(c, vC.get(c.id)!, ["titulo", "texto", "kcal", "proteina"]));
  for (const b of r.bloques ?? []) {
    if (b.tipo !== "comida") continue;
    const v = vB.get(b.id);
    const cambiaTitulo = !v || !igual(b, v, ["titulo"]), cambiaDetalles = !v || !igual(b, v, ["detalles"]);
    if (!cambiaTitulo && !cambiaDetalles) continue;
    if (v && cambiaTitulo && !cambiaDetalles) errores.push(`«${b.titulo}» (${b.id}): cambia también sus detalles (qué lleva, con cantidades), no dejes los de antes`);
    const c = comidas.find((x) => x.id === pareja(v?.hora ?? b.hora, antes.comidas)?.id) ?? pareja(b.hora, comidas.filter((x) => !vC.has(x.id)));
    if (!c) errores.push(`«${b.titulo}» (${b.id}): añade también su comida en «Comidas de hoy» (texto con cantidades, kcal y proteína)`);
    else if (!comidaCambiada(c)) errores.push(`«${b.titulo}» (${b.id}): cambia también su comida de «Comidas de hoy» (${c.id}): texto con cantidades, kcal y proteína`);
  }
  for (const c of comidas) {
    if (!comidaCambiada(c)) continue;
    const b = (r.bloques ?? antes.bloques).find((x) => x.tipo === "comida" && x.id === (() => {
      const v = vC.get(c.id); let m: Fila | undefined, d = 46;
      for (const y of antes.bloques) if (y.tipo === "comida") { const k = Math.abs(minutos(y.hora) - minutos(v?.hora ?? c.hora)); if (k < d) { d = k; m = y; } }
      return m?.id;
    })());
    if (!b || antes.hechos[b.id] === true || antes.hechos[b.id] === "saltado") continue;
    const v = vB.get(b.id);
    if (v && igual(b, v, ["titulo", "detalles"])) errores.push(`la comida «${c.titulo}» (${c.id}) tiene su bloque «${b.titulo}» (${b.id}): cambia también su título y sus detalles`);
  }
  return errores;
}
