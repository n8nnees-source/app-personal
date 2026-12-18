// Función de Supabase «asistente» («Habla con tu app»): un chat con Claude que lee y cambia los datos de la app.
// - Solo responde a una sesión iniciada (verify_jwt) y lee y escribe con el permiso de esa sesión (RLS).
// - La clave de Claude es el secreto ANTHROPIC_API_KEY de Supabase: nunca va en la página.
// - Modelo claude-haiku-5-5; máximo 1500 tokens por respuesta y 6 llamadas a herramientas por mensaje;
//   a Claude solo le llegan los últimos 10 mensajes de la conversación (tabla chat_mensajes).
// - Reglas fijas que aplica el servidor (reglas.ts), diga lo que diga el modelo: lo tachado no se destacha ni cambia,
//   los rezos a su hora, comidas con cantidades, kcal y proteína (bloque + detalles + «Comidas de hoy», siempre juntos),
//   y al mover un bloque los siguientes que se pisen se empujan detrás.
// - Nada se guarda sin «Aplicar»: lo que Claude cambia es una PROPUESTA (se simula sobre una copia y se guarda en
//   chat_mensajes.propuesta con un resumen legible). Al pulsar Aplicar ({aplicar: id}) se repite sobre los datos de ese
//   momento, con las mismas reglas; Cancelar ({cancelar: id}) la descarta.
// - Las reglas personales (dieta…) NO van aquí: se leen de ajustes.datos.asistente.reglas (el repositorio es público).
// - La app va en inglés: Claude contesta en inglés y el resumen de la propuesta también; los datos del usuario siguen en español.
import Anthropic from "npm:@anthropic-ai/sdk";
import { createClient, type SupabaseClient } from "npm:@supabase/supabase-js@2";
import { revisarDia, hora, minutos, REZOS } from "./reglas.ts";

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const responder = (datos: unknown, estado = 200) =>
  new Response(JSON.stringify(datos), { status: estado, headers: { ...CORS, "Content-Type": "application/json" } });

const MODELO = "claude-haiku-5-5";
const MAX_TOKENS = 1500, MAX_HERRAMIENTAS = 6, HISTORIAL = 10;
// Precio de Haiku 5.5 (dólares por millón de tokens), para el contador del mes
const PRECIO_ENTRADA = 0.10, PRECIO_SALIDA = 0.50;
const FECHA = /^\d{4}-\d{2}-\d{2}$/;
const DIAS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

// deno-lint-ignore no-explicit-any
type Cualquiera = any;
type Fila = Record<string, Cualquiera>;

// ---------- Tablas que el asistente puede leer y escribir ----------
// clave: columnas de la clave (además de user_id) · fecha: columna para filtrar por fechas · escribir: columnas que puede tocar
const TABLAS: Record<string, { clave: string[]; fecha?: string; escribir?: string[]; columnas?: string }> = {
  eventos: { clave: ["id"], fecha: "fecha", escribir: ["fecha", "hora", "hasta", "titulo", "tipo", "notas", "hecho"] },
  habitos: { clave: ["id"], escribir: ["nombre", "orden", "activo"] },
  habitos_dia: { clave: ["fecha"], fecha: "fecha" },              // se marcan con «marcar»
  agua: { clave: ["fecha"], fecha: "fecha" },                     // se suma con «sumar_agua»
  pesos: { clave: ["fecha"], fecha: "fecha", escribir: ["kg"] },
  entrenos: { clave: ["id"], fecha: "fecha", escribir: ["fecha", "rutina", "fuente", "inicio", "fin", "notas"] },
  series: { clave: ["id"], escribir: ["entreno", "ejercicio", "orden", "n", "tipo", "kg", "reps", "hecha"] },
  rutinas: { clave: ["id"], escribir: ["nombre", "notas", "ejercicios", "orden"] },
  ejercicios: { clave: ["id"], escribir: ["nombre", "paso_kg", "descanso_seg", "notas"] },
  objetivos: { clave: ["id"], fecha: "fecha_limite", escribir: ["area", "tipo", "texto", "fecha_limite", "meta", "paso", "unidad", "hecho_el", "cuenta", "orden"] },
  semanas: { clave: ["lunes"], fecha: "lunes", escribir: ["foco"] },
  llamadas: { clave: ["id"], fecha: "fecha", escribir: ["empresa", "telefono", "resultado", "fecha", "orden"] },
  plan_secciones: { clave: ["id"], escribir: ["tipo", "titulo", "contenido", "orden"] },
  salud: { clave: ["fecha"], fecha: "fecha", columnas: "fecha, horas_sueno, profundo, ligero, rem, pasos, pulso_reposo" },   // solo leer
  rezos: { clave: ["fecha"], fecha: "fecha", columnas: "fecha, fajr, dhuhr, asr, maghrib, isha" },                         // solo leer
};
const LEGIBLES = Object.keys(TABLAS);
const ESCRIBIBLES = Object.keys(TABLAS).filter((t) => TABLAS[t].escribir);

// ---------- Herramientas ----------
const HERRAMIENTAS = [
  {
    name: "leer_dia",
    description: "Reads the plan for a day (blocks, meals, what is ticked, top 3, note and prayer times). If the day does not exist yet, returns its template.",
    input_schema: { type: "object", properties: { fecha: { type: "string", description: "YYYY-MM-DD" } }, required: ["fecha"] },
  },
  {
    name: "cambiar_dia",
    description: "Changes blocks and/or meals of a day (today, tomorrow or any). Send ONLY what changes: for an existing block or meal, its id and the new fields; " +
      "for a new one, id \"\" and every field. To remove, put their ids in \"quitar\". If a time changes, send only that block: the following ones " +
      "that overlap are pushed back automatically. A meal is changed as a whole: block (titulo + detalles) and its entry in comidas (texto, kcal, proteina). " +
      "A meal the user says they HAVE eaten: \"hecha\": true. Nothing is saved until they press Apply.",
    input_schema: {
      type: "object",
      properties: {
        fecha: { type: "string", description: "YYYY-MM-DD" },
        bloques: {
          type: "array",
          items: {
            type: "object",
            properties: {
              id: { type: "string" }, hora: { type: "string", description: "HH:MM" }, hasta: { type: ["string", "null"] },
              tipo: { type: "string", enum: ["estudio", "comida", "rezo", "tu", "negocio"] }, titulo: { type: "string" },
              detalles: { type: "array", items: { type: "string" } }, motivo: { type: ["string", "null"] },
            },
            required: ["id"],
          },
        },
        comidas: {
          type: "array",
          items: {
            type: "object",
            properties: {
              id: { type: "string" }, hora: { type: "string" }, titulo: { type: "string" },
              texto: { type: "string", description: "Foods with exact quantities (g, ml or units)" },
              kcal: { type: "number" }, proteina: { type: "number", description: "grams" }, hecha: { type: "boolean" },
            },
            required: ["id"],
          },
        },
        quitar: { type: "array", items: { type: "string" }, description: "ids of blocks or meals to remove" },
      },
      required: ["fecha"],
    },
  },
  {
    name: "marcar",
    description: "Ticks something on a day: a block or a meal (by its id in the day) or a checkbox (by its id in habitos). " +
      "estado \"hecho\" (done) or \"saltado\" (not doing it; checkboxes only \"hecho\"). Cannot untick.",
    input_schema: {
      type: "object",
      properties: { fecha: { type: "string" }, id: { type: "string" }, estado: { type: "string", enum: ["hecho", "saltado"] } },
      required: ["fecha", "id", "estado"],
    },
  },
  {
    name: "sumar_agua",
    description: "Adds water drunk on a day (ml). Reaching the target ticks the water checkbox automatically.",
    input_schema: { type: "object", properties: { fecha: { type: "string" }, ml: { type: "integer" } }, required: ["fecha", "ml"] },
  },
  {
    name: "leer",
    description: `Reads rows from a table. Tables: ${LEGIBLES.join(", ")}. "desde"/"hasta" filter by its date; "igual" filters by columns (e.g. {"entreno":"e1"} in series).`,
    input_schema: {
      type: "object",
      properties: {
        tabla: { type: "string", enum: LEGIBLES }, desde: { type: "string" }, hasta: { type: "string" },
        igual: { type: "object" }, limite: { type: "integer", description: "max. 60" },
      },
      required: ["tabla"],
    },
  },
  {
    name: "guardar",
    description: `Creates or changes ONE row of: ${ESCRIBIBLES.join(", ")}. To change, send its key (id, fecha or lunes) and only the new columns; ` +
      "to create, no id (I set it). Columns: eventos (fecha, hora and hasta HH:MM or null = all day, titulo, tipo examen|entrega|cita|cancelado|otro, notas, hecho); " +
      "pesos (fecha, kg); objetivos (area fisico|negocio|estudios|habitos|semana, tipo casilla|contador|peso, texto, meta, paso, unidad, cuenta, fecha_limite, hecho_el); " +
      "semanas (lunes, foco); llamadas (empresa, telefono, resultado, fecha); habitos (nombre, orden, activo); plan_secciones (tipo dieta|entreno, titulo, contenido); " +
      "rutinas (nombre, notas, ejercicios [{nombre, series, reps, descanso, notas}]); ejercicios (nombre, paso_kg, descanso_seg); entrenos (fecha, rutina, inicio, fin); " +
      "series (entreno, ejercicio, n, tipo normal|calentamiento|fallo, kg, reps). Days (blocks and meals) go through cambiar_dia.",
    input_schema: {
      type: "object",
      properties: { tabla: { type: "string", enum: ESCRIBIBLES }, fila: { type: "object" } },
      required: ["tabla", "fila"],
    },
  },
  {
    name: "borrar",
    description: "Deletes ONE row of a table (not days). It is deleted when the user presses Apply.",
    input_schema: {
      type: "object",
      properties: { tabla: { type: "string", enum: ESCRIBIBLES }, clave: { type: "string", description: "its id, fecha or lunes" } },
      required: ["tabla", "clave"],
    },
  },
];

const SISTEMA = `You are the assistant inside a personal organisation app (day plan, meals, calendar, checkboxes, water, weight, gym, goals, calls).
You chat with its owner.

How you talk: ALWAYS in English (British spelling), even when the user writes in Spanish or earlier messages are in Spanish.
Talk to them as "you", short and to the point. No greetings or filler. No markdown (no ** or #); at most hyphens for short lists.
The user's data (block titles, meals, goals, events…) is in Spanish: quote it exactly as it is and never translate it.
Write the titles, details and meal texts you create in Spanish too, like the rest of their data. Only your replies are in English.

Fixed rules:
- Anything ticked (done or "not doing it") is never unticked, and its id, time and text never change.
- Prayers have a fixed time: do not move them.
- Meals are always exact: every food with its quantity (grams, ml or units), plus the meal's kcal and protein. Get the numbers right.
- When you change a meal, ALWAYS change three things in the same cambiar_dia call: the title of that meal's block, its details
  (every food with its quantity) and its entry in comidas ("Meals for today": text with quantities, approximate kcal and protein).
- If a time changes, send only the block that changes: the server pushes back the following blocks that overlap (ticked items and prayers do not move).
- If they tell you something they have eaten: log it as eaten, with "hecha": true (current time unless they say otherwise), and adjust the remaining meals
  to hit the day's targets. If it matches a planned meal that is not ticked yet, change that one instead of adding another.
- Use the current time and the day they are viewing: unless they name another day, changes are for that day.
- Nothing is saved until the user presses "Apply" on the summary shown under your message. Use the tools to prepare the changes
  and write one line with what you propose ("I propose: …"). Do not ask for confirmation in writing: that is what the button is for.
- Answer what you can from what you see below without tools. Use at most ${MAX_HERRAMIENTAS} tool calls per message.
- If a tool returns an error, fix it or explain it; never say something is done when it is not.
- After preparing changes, say in ONE line what changes (e.g. "I propose: gym at 21:00 and the rest moved back.").
- For questions ("what's next?"), answer in one or two lines with the time.`;

// ---------- Utilidades ----------
const dos = (n: number) => String(n).padStart(2, "0");
const sumarDias = (f: string, n: number) => { const d = new Date(f + "T12:00:00Z"); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const isodow = (f: string) => { const d = new Date(f + "T12:00:00Z").getUTCDay(); return d === 0 ? 7 : d; };
const nuevoId = (p: string) => p + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
const recortar = (t: string, n = 6000) => (t.length > n ? t.slice(0, n) + "…(truncated)" : t);
const resuelto = (hechos: Fila, id: string) => hechos?.[id] === true || hechos?.[id] === "saltado";

// Aplica las horas de rezo del día a los bloques de rezo (como al crear un día desde su plantilla)
function conRezos(bloques: Fila[], horas: Fila | null) {
  if (!horas) return bloques;
  return bloques.map((b) => {
    const n = b.tipo === "rezo" && REZOS.find((r) => new RegExp(`\\b${r}\\b`, "i").test(String(b.titulo ?? "")));
    const h = n ? hora(horas[n]) : null;
    if (!h) return b;
    const dur = b.hasta ? minutos(String(b.hasta)) - minutos(String(b.hora)) : null;
    const fin = dur != null && dur > 0 ? (() => { const m = minutos(h) + dur; return `${dos(Math.floor(m / 60) % 24)}:${dos(m % 60)}`; })() : b.hasta;
    return { ...b, hora: h, hasta: fin };
  });
}

class Asistente {
  sb: SupabaseClient; uid: string; confirmado: boolean;
  simular: boolean;                                  // true = preparar una propuesta sin escribir nada
  ops: { h: string; e: Fila }[] = [];                // lo que hay que repetir al pulsar Aplicar
  resumen: string[] = [];                            // cambios fuera de los días (calendario, casillas, agua…)
  sim = new Map<string, Fila>();                     // días cambiados en la propuesta (fecha → día)
  originales = new Map<string, Fila>();              // cómo estaban esos días antes
  marcadasSim = new Map<string, Fila>();             // casillas marcadas en la propuesta (fecha → marcadas)
  viendo = "";
  cambios = 0;                       // cambios guardados en este mensaje (para el límite de 5)
  tocado = new Set<string>();        // qué partes de la app hay que refrescar
  hecho: string[] = [];              // una línea por cada cosa guardada (la ve el usuario aunque el modelo no lo diga)
  constructor(sb: SupabaseClient, uid: string, simular: boolean) { this.sb = sb; this.uid = uid; this.simular = simular; this.confirmado = true; }
  apuntar(h: string, e: Fila) { this.ops.push({ h, e }); }

  async horasRezo(fecha: string) {
    const { data } = await this.sb.from("rezos").select("fajr, dhuhr, asr, maghrib, isha").eq("fecha", fecha).maybeSingle();
    return data as Fila | null;
  }

  // El día tal como está, o su plantilla si aún no existe
  async dia(fecha: string): Promise<Fila> {
    if (this.sim.has(fecha)) return structuredClone(this.sim.get(fecha)!);
    const d = await this.diaGuardado(fecha);
    if (!this.originales.has(fecha)) this.originales.set(fecha, structuredClone(d));
    return d;
  }

  async diaGuardado(fecha: string): Promise<Fila> {
    const { data, error } = await this.sb.from("dias").select("bloques, comidas, hechos, tres, nota").eq("fecha", fecha).maybeSingle();
    if (error) throw new Error(error.message);
    const horas = await this.horasRezo(fecha);
    if (data) return { existe: true, horas, bloques: data.bloques ?? [], comidas: data.comidas ?? [], hechos: data.hechos ?? {}, tres: data.tres ?? [], nota: data.nota ?? "" };
    const { data: p } = await this.sb.from("plantillas").select("bloques, comidas").eq("dia_semana", isodow(fecha)).maybeSingle();
    return { existe: false, horas, bloques: conRezos(p?.bloques ?? [], horas), comidas: p?.comidas ?? [], hechos: {}, tres: [], nota: "" };
  }

  // Crea la fila del día (desde su plantilla) si aún no existe, sin pisar nada
  async asegurarDia(fecha: string, d: Fila) {
    if (d.existe || this.simular) return;
    const { error } = await this.sb.from("dias").upsert(
      { user_id: this.uid, fecha, bloques: d.bloques, comidas: d.comidas },
      { onConflict: "user_id,fecha", ignoreDuplicates: true },
    );
    if (error) throw new Error(error.message);
  }

  async casillas() {
    const { data } = await this.sb.from("habitos").select("id, nombre, activo").eq("activo", true).order("orden");
    return (data ?? []) as Fila[];
  }

  // ----- Herramientas -----
  async leer_dia({ fecha }: Fila) {
    if (!FECHA.test(String(fecha))) return "Error: fecha must be YYYY-MM-DD.";
    const d = await this.dia(fecha);
    const corto = (b: Fila) => ({ id: b.id, hora: b.hora, hasta: b.hasta ?? null, tipo: b.tipo, titulo: b.titulo, estado: d.hechos[b.id] === true ? "hecho" : d.hechos[b.id] === "saltado" ? "saltado" : "pendiente" });
    return JSON.stringify({
      fecha, dia: DIAS[isodow(fecha) % 7], creado: d.existe,
      bloques: d.bloques.map(corto),
      comidas: d.comidas.map((c: Fila) => ({ ...corto(c), texto: c.texto, kcal: c.kcal, proteina: c.proteina })),
      tres: d.tres, nota: d.nota || undefined,
    });
  }

  async cambiar_dia({ fecha, bloques, comidas, quitar }: Fila) {
    if (!FECHA.test(String(fecha))) return "Error: fecha must be YYYY-MM-DD.";
    const d = await this.dia(fecha);
    const fuera = new Set((Array.isArray(quitar) ? quitar : []).map(String));
    // Junta lo que cambia con lo que había: un id que ya existe se completa con sus campos de antes
    const juntar = (antes: Fila[], parches: unknown) => {
      if (!Array.isArray(parches) && !antes.some((x) => fuera.has(x.id))) return undefined;
      const lista = antes.filter((x) => !fuera.has(x.id)).map((x) => ({ ...x }));
      for (const p of Array.isArray(parches) ? parches : []) {
        if (!p || typeof p !== "object") continue;
        const i = lista.findIndex((x) => x.id === p.id && p.id);
        if (i >= 0) lista[i] = { ...lista[i], ...p };
        else lista.push({ ...p, id: p.id && !antes.some((x) => x.id === p.id) ? p.id : "" });
      }
      return lista;
    };
    const nb = juntar(d.bloques, bloques), nc = juntar(d.comidas, comidas);
    if (!nb && !nc) return "Error: nothing to change.";
    const r = revisarDia({ bloques: d.bloques, comidas: d.comidas, hechos: d.hechos }, { bloques: nb, comidas: nc }, d.horas, this.confirmado, this.cambios);
    if (!r.ok) return r.error!;
    if (this.simular) {
      const hechos = { ...d.hechos };
      for (const id of r.tachar) hechos[id] = true;
      this.sim.set(fecha, { ...d, bloques: r.bloques ?? d.bloques, comidas: r.comidas ?? d.comidas, hechos });
      this.apuntar("cambiar_dia", { fecha, bloques, comidas, quitar });
      this.tocado.add("dias:" + fecha);
      return `Prepared (saved when they press Apply)${r.empujados.length ? `; pushed back: ${r.empujados.join(", ")}` : ""}${r.repuestos.length ? `; ticked items (${r.repuestos.join(", ")}) stay as they were` : ""}${r.rezosFijados.length ? "; prayers keep their time" : ""}.`;
    }
    await this.asegurarDia(fecha, d);
    const cambios: Fila = { actualizado: new Date().toISOString() };
    if (r.bloques) cambios.bloques = r.bloques;
    if (r.comidas) cambios.comidas = r.comidas;
    const { error } = await this.sb.from("dias").update(cambios).eq("fecha", fecha);
    if (error) return `Error saving: ${error.message}`;
    for (const id of r.tachar) await this.sb.rpc("poner_hecho", { p_fecha: fecha, p_id: id, p_valor: true });
    const n = r.cambios.anadidos + r.cambios.quitados + r.cambios.cambiados;
    this.cambios += n;
    this.tocado.add("dias:" + fecha);
    const partes = [r.cambios.anadidos && `${r.cambios.anadidos} added`, r.cambios.cambiados && `${r.cambios.cambiados} changed`, r.cambios.quitados && `${r.cambios.quitados} removed`].filter(Boolean);
    this.hecho.push(`Day ${fecha}: ${partes.join(", ") || "no changes"}${r.tachar.length ? `, ${r.tachar.length} ticked` : ""}`);
    const avisos = [
      r.repuestos.length && `ticked items (${r.repuestos.join(", ")}) were left as they were`,
      r.rezosFijados.length && `prayers (${r.rezosFijados.join(", ")}) kept their time`,
    ].filter(Boolean);
    return `Saved: ${partes.join(", ") || "nothing different"}.${avisos.length ? " Note: " + avisos.join("; ") + "." : ""}`;
  }

  async marcar({ fecha, id, estado }: Fila) {
    if (!FECHA.test(String(fecha)) || !id) return "Error: missing fecha or id.";
    if (estado !== "hecho" && estado !== "saltado") return "Error: estado must be \"hecho\" or \"saltado\". Unticking is not possible.";
    const casilla = (await this.casillas()).find((h) => h.id === id);
    if (casilla) {
      if (estado !== "hecho") return "Error: a checkbox can only be marked as done.";
      const { data } = await this.sb.from("habitos_dia").select("marcadas").eq("fecha", fecha).maybeSingle();
      const marcadas = { ...(data?.marcadas ?? {}), ...(this.marcadasSim.get(fecha) ?? {}) };
      if (marcadas[id] === true) return `"${casilla.nombre}" was already ticked.`;
      marcadas[id] = true;
      if (this.simular) {
        this.marcadasSim.set(fecha, marcadas); this.apuntar("marcar", { fecha, id, estado });
        this.resumen.push(`Tick the checkbox "${casilla.nombre}"${fecha !== this.viendo ? ` (${fecha})` : ""}`); this.tocado.add("habitos_dia:" + fecha);
        return "Prepared (saved when they press Apply).";
      }
      const { error } = await this.sb.from("habitos_dia").upsert({ user_id: this.uid, fecha, marcadas }, { onConflict: "user_id,fecha" });
      if (error) return `Error: ${error.message}`;
      this.cambios++; this.tocado.add("habitos_dia:" + fecha); this.hecho.push(`Checkbox "${casilla.nombre}" ticked`);
      return `Ticked the checkbox "${casilla.nombre}".`;
    }
    const d = await this.dia(fecha);
    const cosa = [...d.bloques, ...d.comidas].find((x: Fila) => x.id === id);
    if (!cosa) return `Error: no block, meal or checkbox with id "${id}" on that day.`;
    if (resuelto(d.hechos, id)) return `"${cosa.titulo}" was already ticked; it is not changed.`;
    const valor = estado === "hecho" ? true : "saltado";
    if (this.simular) {
      this.sim.set(fecha, { ...d, hechos: { ...d.hechos, [id]: valor } });
      this.apuntar("marcar", { fecha, id, estado }); this.tocado.add("dias:" + fecha);
      return "Prepared (saved when they press Apply).";
    }
    await this.asegurarDia(fecha, d);
    const { error } = await this.sb.rpc("poner_hecho", { p_fecha: fecha, p_id: id, p_valor: valor });
    if (error) return `Error: ${error.message}`;
    // «Las 3 de hoy» unidas a ese bloque se marcan solas (como en la app)
    if (valor === true && Array.isArray(d.tres) && d.tres.some((t: Fila) => t.bloque === id)) {
      const tres = d.tres.map((t: Fila) => (t.bloque === id ? { ...t, estado: "hecho", hecho: true } : t));
      await this.sb.from("dias").update({ tres }).eq("fecha", fecha);
    }
    this.cambios++; this.tocado.add("dias:" + fecha);
    this.hecho.push(`"${cosa.titulo}" ${valor === true ? "ticked" : "skipped"}`);
    return `"${cosa.titulo}" ${valor === true ? "ticked" : "marked as not doing it"}.`;
  }

  async sumar_agua({ fecha, ml }: Fila) {
    const n = Math.round(Number(ml));
    if (!FECHA.test(String(fecha)) || !n || Math.abs(n) > 5000) return "Error: fecha YYYY-MM-DD and ml between -5000 and 5000.";
    const { data: aj } = await this.sb.from("ajustes").select("datos").maybeSingle();
    const agua = aj?.datos?.agua ?? {};
    const d = await this.dia(fecha);
    const { data: rts } = await this.sb.from("rutinas").select("nombre");
    const nombres = (rts ?? []).map((r: Fila) => String(r.nombre ?? "").toLowerCase()).filter((x: string) => x.length >= 3);
    const gym = d.bloques.some((b: Fila) => { const t = String(b.titulo ?? "").toLowerCase(); return /gimnasio|gym|entreno/.test(t) || nombres.some((x: string) => t.includes(x)); });
    const meta = gym ? (agua.meta_gimnasio ?? 4000) : (agua.meta ?? 3500);
    if (this.simular) {
      this.apuntar("sumar_agua", { fecha, ml: n }); this.tocado.add("agua:" + fecha);
      this.resumen.push(`Water ${n > 0 ? "+" : ""}${n} ml${fecha !== this.viendo ? ` (${fecha})` : ""}`);
      return "Prepared (saved when they press Apply).";
    }
    const { data, error } = await this.sb.rpc("sumar_agua", { p_fecha: fecha, p_ml: n, p_meta: meta });
    if (error) return `Error: ${error.message}`;
    this.cambios++; this.tocado.add("agua:" + fecha); this.hecho.push(`Water ${n > 0 ? "+" : ""}${n} ml`);
    return `Added. Day total: ${JSON.stringify(data)} ml of ${meta}.`;
  }

  async leer({ tabla, desde, hasta, igual, limite }: Fila) {
    const t = TABLAS[tabla];
    if (!t) return `Error: invalid table. You can read: ${LEGIBLES.join(", ")}.`;
    let q = this.sb.from(tabla).select(t.columnas ?? "*");
    if (t.fecha && FECHA.test(String(desde))) q = q.gte(t.fecha, desde);
    if (t.fecha && FECHA.test(String(hasta))) q = q.lte(t.fecha, hasta);
    if (igual && typeof igual === "object") for (const [k, v] of Object.entries(igual)) if (/^[a-z_]+$/.test(k)) q = q.eq(k, v as string);
    q = q.order(t.fecha ?? (t.clave[0] === "id" ? "id" : t.clave[0]), { ascending: !t.fecha }).limit(Math.min(60, Math.max(1, Number(limite) || 30)));
    const { data, error } = await q;
    if (error) return `Error: ${error.message}`;
    return recortar(JSON.stringify((data ?? []).map((f: Fila) => { const { user_id: _u, ...resto } = f; return resto; })));
  }

  async guardar({ tabla, fila }: Fila) {
    const t = TABLAS[tabla];
    if (!t?.escribir) return `Error: cannot write to "${tabla}". You can: ${ESCRIBIBLES.join(", ")} (days, with cambiar_dia).`;
    if (!fila || typeof fila !== "object") return "Error: missing fila.";
    const k = t.clave[0];
    let clave = fila[k] != null ? String(fila[k]) : "";
    if (k !== "id" && !FECHA.test(clave)) return `Error: missing "${k}" (YYYY-MM-DD).`;
    if (k === "lunes" && isodow(clave) !== 1) return "Error: \"lunes\" must be a Monday.";
    let antes: Fila | null = null;
    if (clave) {
      const { data } = await this.sb.from(tabla).select("*").eq(k, clave).maybeSingle();
      antes = data as Fila | null;
    } else clave = nuevoId(tabla[0]);
    const nueva: Fila = { ...(antes ?? {}), user_id: this.uid, [k]: clave };
    for (const c of t.escribir) if (c in fila) nueva[c] = fila[c];
    // Validaciones básicas
    if (tabla === "eventos") {
      if (!FECHA.test(String(nueva.fecha)) || !String(nueva.titulo ?? "").trim()) return "Error: an event needs fecha (YYYY-MM-DD) and titulo.";
      if (!["examen", "entrega", "cita", "cancelado", "otro"].includes(nueva.tipo ?? "otro")) nueva.tipo = "otro";
      nueva.hora = nueva.hora ? hora(nueva.hora) : null; nueva.hasta = nueva.hasta ? hora(nueva.hasta) : null;
      if (antes?.hecho === true && nueva.hecho === false) return "Error: that event is ticked and cannot be unticked.";
      nueva.actualizado = new Date().toISOString();
    }
    if (tabla === "objetivos" && antes?.hecho_el && !nueva.hecho_el) return "Error: that goal is done and cannot be unticked.";
    if (tabla === "pesos" && !(Number(nueva.kg) >= 30 && Number(nueva.kg) <= 250)) return "Error: weight must be between 30 and 250 kg.";
    if (tabla === "series" && !nueva.entreno) return "Error: a set needs its entreno (id).";
    if (this.simular) {
      this.apuntar("guardar", { tabla, fila: { ...fila, [k]: clave } }); this.tocado.add(tabla);
      this.resumen.push(describir(tabla, nueva, antes));
      return `Prepared (${k} ${clave}; saved when they press Apply).`;
    }
    const { error } = await this.sb.from(tabla).upsert(nueva, { onConflict: ["user_id", ...t.clave].join(",") });
    if (error) return `Error: ${error.message}`;
    this.cambios++; this.tocado.add(tabla);
    const nombre = nueva.titulo ?? nueva.texto ?? nueva.nombre ?? nueva.empresa ?? nueva.foco ?? (nueva.kg ? `${nueva.kg} kg` : clave);
    this.hecho.push(`${antes ? "Changed" : "Added"} in ${NOMBRE_TABLA[tabla] ?? tabla}: ${String(nombre).slice(0, 60)}`);
    return `${antes ? "Changed" : "Created"} (${k} ${clave}).`;
  }

  async borrar({ tabla, clave }: Fila) {
    const t = TABLAS[tabla];
    if (!t?.escribir) return `Error: cannot delete in "${tabla}".`;
    if (this.simular) {
      const { data: f } = await this.sb.from(tabla).select("*").eq(t.clave[0], String(clave)).maybeSingle();
      if (!f) return "Error: nothing with that key.";
      this.apuntar("borrar", { tabla, clave }); this.tocado.add(tabla);
      this.resumen.push(`Delete from ${NOMBRE_TABLA[tabla] ?? tabla}: ${String(f.titulo ?? f.texto ?? f.nombre ?? f.empresa ?? clave).slice(0, 60)}`);
      return "Prepared (deleted when they press Apply).";
    }
    const { data, error } = await this.sb.from(tabla).delete().eq(t.clave[0], String(clave)).select();
    if (error) return `Error: ${error.message}`;
    if (!data?.length) return "Error: there was nothing with that key.";
    this.cambios++; this.tocado.add(tabla); this.hecho.push(`Deleted in ${NOMBRE_TABLA[tabla] ?? tabla}: ${clave}`);
    return "Deleted.";
  }

  async usar(nombre: string, entrada: Fila): Promise<string> {
    try {
      switch (nombre) {
        case "leer_dia": return await this.leer_dia(entrada);
        case "cambiar_dia": return await this.cambiar_dia(entrada);
        case "marcar": return await this.marcar(entrada);
        case "sumar_agua": return await this.sumar_agua(entrada);
        case "leer": return await this.leer(entrada);
        case "guardar": return await this.guardar(entrada);
        case "borrar": return await this.borrar(entrada);
        default: return `Error: there is no tool "${nombre}".`;
      }
    } catch (e) {
      return `Error: ${e instanceof Error ? e.message : String(e)}`;
    }
  }
}

// ---------- Resumen legible de una propuesta ----------
const NOMBRE_TABLA: Record<string, string> = {
  eventos: "Calendar", habitos: "Checkboxes", pesos: "Weight", entrenos: "Workouts", series: "Sets", rutinas: "Routines",
  ejercicios: "Exercises", objetivos: "Goals", semanas: "Week", llamadas: "Calls", plan_secciones: "Plan",
};
const TIPO_EVENTO: Record<string, string> = { examen: "exam", entrega: "deadline", cita: "appointment", cancelado: "cancelled" };
function describir(tabla: string, f: Fila, antes: Fila | null) {
  const n = NOMBRE_TABLA[tabla] ?? tabla;
  if (tabla === "eventos") return `${n}: ${antes ? "change" : "add"} "${f.titulo}" on ${f.fecha}${f.hora ? ` at ${f.hora}${f.hasta ? `–${f.hasta}` : ""}` : " (all day)"}${f.tipo && f.tipo !== "otro" ? ` · ${TIPO_EVENTO[f.tipo] ?? f.tipo}` : ""}`;
  if (tabla === "pesos") return `${n}: ${f.kg} kg on ${f.fecha}`;
  if (tabla === "semanas") return `${n} of ${f.lunes}: focus "${f.foco}"`;
  const nombre = f.titulo ?? f.texto ?? f.nombre ?? f.empresa ?? f.id;
  return `${n}: ${antes ? "change" : "add"} "${String(nombre).slice(0, 60)}"`;
}
const rango = (b: Fila) => `${b.hora}${b.hasta ? `–${b.hasta}` : ""}`;
const lista = (v: unknown) => (Array.isArray(v) ? v.join(" · ") : "");
// Lo que cambia en un día, en líneas cortas
function resumenDia(antes: Fila, despues: Fila): string[] {
  const out: string[] = [];
  const vB = new Map((antes.bloques as Fila[]).map((b) => [b.id, b])), nB = new Map((despues.bloques as Fila[]).map((b) => [b.id, b]));
  for (const b of despues.bloques as Fila[]) {
    const v = vB.get(b.id);
    if (!v) { out.push(`Add ${rango(b)} ${b.titulo}`); continue; }
    const partes: string[] = [];
    if (v.hora !== b.hora || (v.hasta ?? null) !== (b.hasta ?? null)) partes.push(`${rango(v)} → ${rango(b)}`);
    if (v.titulo !== b.titulo) partes.push(`"${v.titulo}" → "${b.titulo}"`);
    if (lista(v.detalles) !== lista(b.detalles)) partes.push(`details: ${lista(b.detalles) || "(none)"}`);
    if (partes.length) out.push(`${v.titulo !== b.titulo ? "" : b.titulo + ": "}${partes.join("; ")}`);
  }
  for (const v of antes.bloques as Fila[]) if (!nB.has(v.id)) out.push(`Remove ${rango(v)} ${v.titulo}`);
  const vC = new Map((antes.comidas as Fila[]).map((c) => [c.id, c]));
  for (const c of despues.comidas as Fila[]) {
    const v = vC.get(c.id);
    const datos = `${c.texto} · ${c.kcal} kcal · ${c.proteina} g protein`;
    if (!v) out.push(`Meals › add ${c.hora} ${c.titulo}: ${datos}`);
    else if (v.texto !== c.texto || v.kcal !== c.kcal || v.proteina !== c.proteina || v.titulo !== c.titulo) out.push(`Meals › ${c.titulo}: ${datos}`);
    else if (v.hora !== c.hora) out.push(`Meals › ${c.titulo}: ${v.hora} → ${c.hora}`);
  }
  for (const c of antes.comidas as Fila[]) if (!(despues.comidas as Fila[]).some((x) => x.id === c.id)) out.push(`Meals › remove ${c.titulo}`);
  const todo = [...(despues.bloques as Fila[]), ...(despues.comidas as Fila[])];
  for (const [id, v] of Object.entries(despues.hechos as Fila)) {
    if ((antes.hechos as Fila)[id] === v) continue;
    const x = todo.find((y) => y.id === id);
    if (x) out.push(`${v === true ? "Tick" : "Not doing"}: ${x.titulo}`);
  }
  return out;
}

// Lo que el asistente ve sin gastar herramientas: el día que está viendo, por encima
async function contexto(a: Asistente, viendo: string, hoy: string, ahora: string) {
  const [d, cas, marcas, agua, aj] = await Promise.all([
    a.dia(viendo),
    a.casillas(),
    a.sb.from("habitos_dia").select("marcadas").eq("fecha", viendo).maybeSingle(),
    a.sb.from("agua").select("ml").eq("fecha", viendo).maybeSingle(),
    a.sb.from("ajustes").select("datos").maybeSingle(),
  ]);
  const estado = (id: string) => (d.hechos[id] === true ? " [done]" : d.hechos[id] === "saltado" ? " [not doing it]" : "");
  const bloques = d.bloques.map((b: Fila) => `${b.id} ${rango(b)} ${b.titulo}${b.tipo ? ` (${b.tipo})` : ""}${estado(b.id)}${lista(b.detalles) ? ` — ${lista(b.detalles)}` : ""}`);
  const comidas = d.comidas.map((c: Fila) => `${c.id} ${c.hora} ${c.titulo}: ${c.texto ?? ""} · ${c.kcal ?? "?"} kcal, ${c.proteina ?? "?"} g protein${estado(c.id)}`);
  const kcal = d.comidas.reduce((s: number, c: Fila) => s + (Number(c.kcal) || 0), 0), prot = d.comidas.reduce((s: number, c: Fila) => s + (Number(c.proteina) || 0), 0);
  const marcadas = marcas.data?.marcadas ?? {};
  const reglas = String(aj.data?.datos?.asistente?.reglas ?? "").trim();
  const cual = viendo === hoy ? "today" : viendo === sumarDias(hoy, 1) ? "tomorrow" : viendo === sumarDias(hoy, -1) ? "yesterday" : DIAS[isodow(viendo) % 7] + " " + viendo;
  return `${reglas ? `User's rules (written in Spanish):\n${reglas}\n\n` : ""}Today is ${DIAS[isodow(hoy) % 7]} ${hoy} and the time is ${ahora} (the day starts at 5:00).
They are viewing in the app: ${cual} (${viendo}).${d.existe ? "" : " That day does not exist yet: this is its template."}
Blocks (id time title — details):
${bloques.join("\n") || "(none)"}
Meals that day (total ${kcal} kcal, ${prot} g protein):
${comidas.join("\n") || "(none)"}
Checkboxes (id name): ${cas.map((h) => `${h.id} ${h.nombre}${marcadas[h.id] === true ? " [done]" : ""}`).join(" · ") || "(none)"}
Water: ${agua.data?.ml ?? 0} ml.${d.tres?.length ? `\nTop 3: ${d.tres.map((t: Fila) => `${t.texto} (${t.estado})`).join(" · ")}` : ""}`;
}

// Historial para Claude: empieza por el usuario y alterna (dos seguidos del mismo se juntan)
function historial(filas: Fila[]) {
  const msgs: { role: "user" | "assistant"; content: string }[] = [];
  for (const f of filas) {
    const role = f.rol === "usuario" ? "user" : "assistant";
    if (!msgs.length && role === "assistant") continue;
    const nota = f.estado === "aplicada" ? " [applied]" : f.estado === "cancelada" ? " [cancelled: not saved]" : f.estado === "pendiente" ? " [not applied yet]" : "";
    const texto = String(f.texto) + (role === "assistant" ? nota : "");
    const ult = msgs[msgs.length - 1];
    if (ult?.role === role) ult.content += "\n" + texto;
    else msgs.push({ role, content: texto });
  }
  return msgs;
}

async function gastoMes(sb: SupabaseClient) {
  const d = new Date(), inicio = `${d.getUTCFullYear()}-${dos(d.getUTCMonth() + 1)}-01`;
  const { data } = await sb.from("chat_mensajes").select("entrada, salida").gte("creado", inicio).limit(5000);
  const e = (data ?? []).reduce((s: number, f: Fila) => s + (f.entrada || 0), 0), s = (data ?? []).reduce((t: number, f: Fila) => t + (f.salida || 0), 0);
  return Math.round(((e * PRECIO_ENTRADA + s * PRECIO_SALIDA) / 1e6) * 10000) / 10000;
}

// Aplicar una propuesta: se repite cada paso sobre los datos de ahora (con las mismas reglas: lo tachado sigue intocable)
async function aplicar(sb: SupabaseClient, uid: string, id: number) {
  const { data: m } = await sb.from("chat_mensajes").select("id, propuesta, estado").eq("id", id).maybeSingle();
  if (!m?.propuesta) return responder({ ok: false, error: "sin_propuesta", mensaje: "I cannot find that proposal." }, 404);
  if (m.estado !== "pendiente") return responder({ ok: false, error: "ya_resuelta", mensaje: m.estado === "aplicada" ? "It was already applied." : "That proposal is no longer valid." }, 409);
  const a = new Asistente(sb, uid, false);
  const errores: string[] = [];
  for (const op of (m.propuesta.ops ?? []) as { h: string; e: Fila }[]) {
    const res = await a.usar(op.h, op.e);
    if (/^(Error|Not saved)/.test(res)) errores.push(res);
  }
  const estado = errores.length && !a.hecho.length ? "fallida" : "aplicada";
  await sb.from("chat_mensajes").update({ estado }).eq("id", id);
  return responder({ ok: estado === "aplicada", estado, hecho: a.hecho, errores, tocado: [...a.tocado], mensaje: errores.join(" ") || undefined });
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (req.method !== "POST") return responder({ error: "metodo", mensaje: "POST only." }, 405);

  const sb = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_ANON_KEY")!, {
    global: { headers: { Authorization: req.headers.get("Authorization") ?? "" } },
  });
  const { data: usuario } = await sb.auth.getUser();
  if (!usuario?.user) return responder({ error: "sin_sesion", mensaje: "Sign in again." }, 401);
  const dueno = Deno.env.get("DUENO_ID");
  if (dueno && usuario.user.id !== dueno) return responder({ error: "no_permitido", mensaje: "This account cannot use the assistant." }, 403);

  let cuerpo: Fila;
  try { cuerpo = await req.json(); } catch { return responder({ error: "json", mensaje: "Malformed request." }, 400); }
  if (cuerpo.solo_gasto) return responder({ ok: true, gasto_mes: await gastoMes(sb) });
  if (cuerpo.aplicar != null) return await aplicar(sb, usuario.user.id, Number(cuerpo.aplicar));
  if (cuerpo.cancelar != null) {
    await sb.from("chat_mensajes").update({ estado: "cancelada" }).eq("id", Number(cuerpo.cancelar)).eq("estado", "pendiente");
    return responder({ ok: true, estado: "cancelada" });
  }
  if (!Deno.env.get("ANTHROPIC_API_KEY")) {
    return responder({ error: "falta_clave", mensaje: "The Claude key is missing: add the ANTHROPIC_API_KEY secret in Supabase." }, 503);
  }

  const mensaje = String(cuerpo.mensaje ?? "").trim().slice(0, 2000);
  const viendo = String(cuerpo.fecha ?? ""), hoy = FECHA.test(String(cuerpo.hoy)) ? String(cuerpo.hoy) : viendo, ahora = hora(cuerpo.ahora);
  const conversacion = String(cuerpo.conversacion ?? "").slice(0, 64);
  if (!mensaje || !FECHA.test(viendo) || !ahora || !conversacion) return responder({ error: "datos", mensaje: "Missing message, date, time or conversation." }, 400);

  // Guardar lo que has escrito y traer los últimos mensajes (este incluido)
  const { error: errG } = await sb.from("chat_mensajes").insert({ user_id: usuario.user.id, conversacion, rol: "usuario", texto: mensaje });
  if (errG) return responder({ error: "guardar", mensaje: errG.message }, 500);
  const { data: previos } = await sb.from("chat_mensajes").select("rol, texto, estado").eq("conversacion", conversacion)
    .order("id", { ascending: false }).limit(HISTORIAL);
  const mensajes: Cualquiera[] = historial((previos ?? []).reverse());

  const a = new Asistente(sb, usuario.user.id, true);   // todo lo que cambie es una propuesta
  a.viendo = viendo;
  const sistema = SISTEMA + "\n\n" + await contexto(a, viendo, hoy, ahora);
  const claude = new Anthropic();
  let usadas = 0, entrada = 0, salida = 0, texto = "";

  try {
    for (let vuelta = 0; vuelta <= MAX_HERRAMIENTAS; vuelta++) {
      const sinHerramientas = usadas >= MAX_HERRAMIENTAS;
      const r: Cualquiera = await claude.messages.create({
        model: MODELO,
        max_tokens: MAX_TOKENS,
        thinking: { type: "disabled" },   // sin pensar: los 1500 tokens son para la respuesta y las herramientas
        output_config: { effort: "low" },
        system: sistema,
        tools: HERRAMIENTAS,
        tool_choice: sinHerramientas ? { type: "none" } : { type: "auto" },
        messages: mensajes,
      } as never);
      entrada += r.usage?.input_tokens ?? 0; salida += r.usage?.output_tokens ?? 0;
      if (r.stop_reason === "refusal") { texto = "I can't do that. Try putting it another way."; break; }
      const textos = r.content.filter((b: Fila) => b.type === "text").map((b: Fila) => b.text).join("\n").trim();
      const usos = r.content.filter((b: Fila) => b.type === "tool_use");
      if (r.stop_reason !== "tool_use" || !usos.length) {
        texto = textos || (r.stop_reason === "max_tokens" ? "The reply was cut off. Ask me in smaller parts." : "");
        break;
      }
      mensajes.push({ role: "assistant", content: r.content });
      const resultados = [];
      for (const u of usos) {
        const res = usadas < MAX_HERRAMIENTAS
          ? await a.usar(u.name, u.input ?? {})
          : `Not done: ${MAX_HERRAMIENTAS} actions already used in this message. Tell the user what is left and ask them to send it in another message.`;
        usadas++;
        resultados.push({ type: "tool_result", tool_use_id: u.id, content: res, ...(res.startsWith("Error") ? { is_error: true } : {}) });
      }
      mensajes.push({ role: "user", content: resultados });
    }
  } catch (e) {
    const msg = e instanceof Anthropic.AuthenticationError ? "The Claude key is not valid. Check the ANTHROPIC_API_KEY secret."
      : e instanceof Anthropic.RateLimitError ? "Claude is busy right now. Try again in a minute."
      : e instanceof Anthropic.APIError ? `Claude failed (${e.status ?? "no connection"}): ${e.message}`
      : `Something went wrong: ${e instanceof Error ? e.message : String(e)}`;
    await sb.from("chat_mensajes").insert({ user_id: usuario.user.id, conversacion, rol: "asistente", texto: msg, entrada, salida });
    return responder({ ok: false, error: "claude", mensaje: msg, gasto_mes: await gastoMes(sb) }, 502);
  }

  // La propuesta: cada día cambiado comparado con cómo estaba, más el resto de cambios
  const lineas: string[] = [];
  for (const [f, despues] of a.sim) {
    const l = resumenDia(a.originales.get(f)!, despues);
    if (l.length && f !== viendo) lineas.push(`${DIAS[isodow(f) % 7]} ${f}:`);
    lineas.push(...l);
  }
  lineas.push(...a.resumen);
  const propuesta = a.ops.length && lineas.length ? { ops: a.ops, resumen: lineas, tocado: [...a.tocado] } : null;
  if (!texto) texto = propuesta ? "Here is my proposal:" : "I'm not sure how to answer that. Could you put it another way?";
  const { data: fila } = await sb.from("chat_mensajes").insert({
    user_id: usuario.user.id, conversacion, rol: "asistente", texto, entrada, salida,
    propuesta, estado: propuesta ? "pendiente" : null,
  }).select("id").single();
  return responder({
    ok: true, id: fila?.id, texto, propuesta: propuesta ? { resumen: propuesta.resumen } : null, estado: propuesta ? "pendiente" : null,
    herramientas: usadas, tokens: { entrada, salida }, gasto_mes: await gastoMes(sb),
  });
});
