// Función de Supabase «cambio-de-planes»: recibe un cambio escrito en Hoy, le pide a Claude que rehaga
// el resto del día y guarda los bloques nuevos en la tabla dias.
// - Solo responde a una sesión iniciada (verify_jwt) y lee y escribe con el permiso de esa sesión (RLS).
// - La clave de Claude es el secreto ANTHROPIC_API_KEY de Supabase: nunca va en la página.
// - Modelo claude-haiku-5-5 con un máximo de 1500 tokens de respuesta.
// - Intocable (lo decide el servidor, no el modelo): lo tachado (hecho o «no lo voy a hacer») siempre; los rezos, las comidas
//   y el gimnasio, salvo que el cambio los nombre. Claude solo los ve como referencia y se reponen tal cual, con su id.
import Anthropic from "npm:@anthropic-ai/sdk";
import { createClient } from "npm:@supabase/supabase-js@2";

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const responder = (datos: unknown, estado = 200) =>
  new Response(JSON.stringify(datos), { status: estado, headers: { ...CORS, "Content-Type": "application/json" } });

const TIPOS = ["estudio", "comida", "rezo", "tu", "negocio"];
const HORA = /^([01]\d|2[0-3]):[0-5]\d$/;
// El día cambia a las 5:00: de 00:00 a 04:59 va al final
const minutos = (h: string) => { const [a, b] = h.split(":").map(Number); return (a < 5 ? a + 24 : a) * 60 + b; };

// Quitar tildes y pasar a minúsculas, para buscar palabras en el cambio
const plano = (t: string) => t.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
// Palabras que «nombran» cada grupo protegido en el texto del cambio
const NOMBRA_REZO = /\b(rezo|rezos|rezar|oracion|oraciones|salat|salah|fajr|dhuhr|duhr|zuhr|asr|maghrib|magrib|isha|mezquita)\b/;
const NOMBRA_COMIDA = /\b(comida|comidas|comer|desayuno|desayunar|almuerzo|almorzar|cena|cenar|merienda|merendar|snack|batido)\b/;
const NOMBRA_GYM = /\b(gimnasio|gym|gimnasia|entreno|entrenar|entrenamiento|pesas)\b/;
const ES_GYM = /\b(gimnasio|gym|entreno)\b/;

type Bloque = { id: string; hora: string; hasta?: string | null; tipo: string; titulo: string; detalles?: string[]; motivo?: string | null; [k: string]: unknown };

const SISTEMA = `Reorganizas el día de un estudiante cuando le surge un cambio de planes. Recibes la hora actual, el cambio
que te cuenta, los bloques FIJOS (no se pueden tocar) y los bloques que SÍ puedes mover. Respondes llamando a guardar_dia.

Reglas:
- En guardar_dia devuelves SOLO los bloques que se pueden mover (y los nuevos que haga falta), nunca los fijos.
- Los fijos están ahí para que no los pises: no pongas nada encima de ellos.
- Solo cambias lo que queda por delante desde la hora actual. Lo anterior pendiente puedes moverlo más tarde o quitarlo si el cambio lo pide.
- Conserva el id de cada bloque que mantengas o muevas. Un bloque nuevo lleva id "". Si quitas uno, no lo devuelvas.
- Horas en formato HH:MM de 24 h. Lo que pasa de medianoche va de 00:00 a 04:59 (el día acaba a las 5:00). "hasta" vacío si no tiene fin.
- No solapes bloques. Deja algo de margen entre bloques si cabe.
- Escribe en español, con títulos cortos como los que ya hay. "motivo": una frase corta de por qué se movió (vacío si no se tocó).
- En "resumen" cuenta en una o dos frases qué has cambiado, hablándole de tú.`;

const HERRAMIENTA = {
  name: "guardar_dia",
  description: "Guarda el día reorganizado: los bloques que se pueden mover (con su nueva hora, o igual si no cambian), los nuevos y un resumen.",
  strict: true,
  input_schema: {
    type: "object",
    additionalProperties: false,
    required: ["bloques", "resumen"],
    properties: {
      resumen: { type: "string" },
      bloques: {
        type: "array",
        items: {
          type: "object",
          additionalProperties: false,
          required: ["id", "hora", "hasta", "tipo", "titulo", "motivo"],
          properties: {
            id: { type: "string" },
            hora: { type: "string" },
            hasta: { type: "string" },
            tipo: { type: "string", enum: TIPOS },
            titulo: { type: "string" },
            motivo: { type: "string" },
          },
        },
      },
    },
  },
};

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (req.method !== "POST") return responder({ error: "Solo POST" }, 405);

  // Cliente con la sesión de quien llama: RLS deja leer y escribir solo sus filas
  const sb = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_ANON_KEY")!, {
    global: { headers: { Authorization: req.headers.get("Authorization") ?? "" } },
  });
  const { data: usuario } = await sb.auth.getUser();
  if (!usuario?.user) return responder({ error: "sin_sesion", mensaje: "Inicia sesión otra vez." }, 401);
  const dueno = Deno.env.get("DUENO_ID");   // opcional: si está, solo esa cuenta puede usarla
  if (dueno && usuario.user.id !== dueno) return responder({ error: "no_permitido", mensaje: "Esta cuenta no puede usar el cambio de planes." }, 403);

  if (!Deno.env.get("ANTHROPIC_API_KEY")) {
    return responder({ error: "falta_clave", mensaje: "Falta la clave de Claude: añade el secreto ANTHROPIC_API_KEY en Supabase." }, 503);
  }

  let cuerpo: { fecha?: string; cambio?: string; ahora?: string };
  try { cuerpo = await req.json(); } catch { return responder({ error: "json", mensaje: "Petición mal formada." }, 400); }
  const fecha = String(cuerpo.fecha ?? ""), cambio = String(cuerpo.cambio ?? "").trim().slice(0, 2000);
  const ahora = HORA.test(String(cuerpo.ahora)) ? String(cuerpo.ahora) : null;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(fecha) || !cambio || !ahora) return responder({ error: "datos", mensaje: "Falta la fecha, la hora o el cambio." }, 400);

  const { data: fila, error: errLeer } = await sb.from("dias").select("bloques, hechos").eq("fecha", fecha).maybeSingle();
  if (errLeer) return responder({ error: "leer", mensaje: errLeer.message }, 500);
  if (!fila) return responder({ error: "sin_dia", mensaje: "Ese día aún no está creado." }, 404);
  const antes: Bloque[] = Array.isArray(fila.bloques) ? fila.bloques : [];
  const hechos: Record<string, unknown> = fila.hechos ?? {};
  const resuelto = (id: string) => hechos[id] === true || hechos[id] === "saltado";

  // ¿Qué nombra el cambio? Lo que no nombre (rezos, comidas, gimnasio) queda fijo
  const { data: rts } = await sb.from("rutinas").select("nombre");
  const rutinas = (rts ?? []).map((r: { nombre: string }) => plano(String(r.nombre ?? "")).trim()).filter((n: string) => n.length >= 3);
  const texto = plano(cambio);
  const nombra: Record<string, boolean> = {
    rezo: NOMBRA_REZO.test(texto),
    comida: NOMBRA_COMIDA.test(texto),
    gym: NOMBRA_GYM.test(texto) || rutinas.some((n: string) => texto.includes(n)),
  };
  const esGym = (b: { titulo?: string }) => { const t = plano(String(b.titulo ?? "")); return ES_GYM.test(t) || rutinas.some((n: string) => t.includes(n)); };
  const grupo = (b: { tipo?: string; titulo?: string }) => b.tipo === "rezo" ? "rezo" : b.tipo === "comida" ? "comida" : esGym(b) ? "gym" : null;
  const protegido = (b: Bloque) => { const g = grupo(b); return g !== null && !nombra[g]; };
  const fijo = (b: Bloque) => resuelto(b.id) || protegido(b);
  const fijos = antes.filter(fijo), movibles = antes.filter((b) => !fijo(b));
  const corto = (b: Bloque) => ({ id: b.id, hora: b.hora, hasta: b.hasta ?? "", tipo: b.tipo, titulo: b.titulo });
  const entrada = {
    fecha, hora_actual: ahora,
    fijos: fijos.map((b) => ({ ...corto(b), por_que: resuelto(b.id) ? "ya resuelto" : grupo(b) })),
    se_pueden_mover: movibles.map(corto),
  };

  const claude = new Anthropic();   // lee ANTHROPIC_API_KEY del entorno
  let respuesta;
  try {
    respuesta = await claude.messages.create({
      model: "claude-haiku-5-5",
      max_tokens: 1500,
      output_config: { effort: "low" },
      system: SISTEMA,
      tools: [HERRAMIENTA],
      // Forzar la herramienta: Haiku 5.5 responde directamente con ella (sin pensar antes), así los 1500 tokens son para el día
      tool_choice: { type: "tool", name: "guardar_dia" },
      messages: [{
        role: "user",
        content: `Mi día ahora mismo:\n${JSON.stringify(entrada)}\n\nCambio de planes: ${cambio}`,
      }],
    } as never);
  } catch (e) {
    if (e instanceof Anthropic.AuthenticationError) return responder({ error: "clave_mala", mensaje: "La clave de Claude no es válida. Revisa el secreto ANTHROPIC_API_KEY." }, 502);
    if (e instanceof Anthropic.RateLimitError) return responder({ error: "limite", mensaje: "Claude está saturado ahora mismo. Prueba en un minuto." }, 429);
    if (e instanceof Anthropic.APIError) return responder({ error: "claude", mensaje: `Claude ha fallado (${e.status ?? "sin conexión"}): ${e.message}` }, 502);
    throw e;
  }

  // deno-lint-ignore no-explicit-any
  const r = respuesta as any;
  if (r.stop_reason === "refusal") return responder({ error: "rechazo", mensaje: "Claude no ha querido hacer este cambio. Escríbelo de otra forma." }, 422);
  if (r.stop_reason === "max_tokens") return responder({ error: "corte", mensaje: "La respuesta se cortó. Prueba con un cambio más corto." }, 502);
  const uso = r.content.find((b: { type: string; name?: string }) => b.type === "tool_use" && b.name === "guardar_dia");
  if (!uso || !Array.isArray(uso.input?.bloques)) return responder({ error: "sin_dia_nuevo", mensaje: "Claude no ha devuelto un día. Prueba otra vez." }, 502);

  // Comprobar lo que vuelve: los fijos se reponen tal cual (lo que diga Claude de ellos se ignora); lo demás, con id único y campos válidos
  const porId = new Map(antes.map((b) => [b.id, b]));
  const idsFijos = new Set(fijos.map((b) => b.id));
  const usados = new Set(idsFijos);
  let n = antes.length;
  const nuevos: Bloque[] = [];
  for (const x of uso.input.bloques) {
    if (!x || typeof x !== "object") continue;
    if (x.id && idsFijos.has(x.id)) continue;   // lo fijo se repone más abajo, sin cambios
    if (!x.id && grupo(x) && !nombra[grupo(x)!]) continue;   // ni rezos, comidas o gimnasio nuevos si no los has nombrado
    const hora = String(x.hora ?? ""), hasta = String(x.hasta ?? "");
    if (!HORA.test(hora) || !TIPOS.includes(x.tipo) || !String(x.titulo ?? "").trim()) continue;
    let id = String(x.id ?? "");
    if (!id || usados.has(id)) { do id = `b${++n}`; while (usados.has(id) || porId.has(id)); }
    usados.add(id);
    const viejo = porId.get(id);
    nuevos.push({
      ...(viejo ?? {}),   // conserva campos extra (p. ej. «importante») de un bloque que ya existía
      id, hora, hasta: HORA.test(hasta) ? hasta : null, tipo: x.tipo, titulo: String(x.titulo).trim().slice(0, 120),
      detalles: Array.isArray(viejo?.detalles) ? viejo!.detalles : [],
      motivo: String(x.motivo ?? "").trim() || null,
    });
  }
  const dia = [...fijos, ...nuevos].sort((a, b) => minutos(a.hora) - minutos(b.hora));
  if (!nuevos.length && movibles.length) return responder({ error: "vacio", mensaje: "Claude ha devuelto un día vacío. No he guardado nada." }, 502);

  const { error: errGuardar } = await sb.from("dias").update({ bloques: dia, actualizado: new Date().toISOString() }).eq("fecha", fecha);
  if (errGuardar) return responder({ error: "guardar", mensaje: errGuardar.message }, 500);
  return responder({ ok: true, resumen: String(uso.input.resumen ?? "").slice(0, 600), bloques: dia, fijos: fijos.length, nombrados: nombra });
});
