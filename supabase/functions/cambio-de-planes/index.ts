// Función de Supabase «cambio-de-planes»: recibe un cambio escrito en Hoy, le pide a Claude que rehaga
// el resto del día y guarda los bloques nuevos en la tabla dias.
// - Solo responde a una sesión iniciada (verify_jwt) y lee y escribe con el permiso de esa sesión (RLS).
// - La clave de Claude es el secreto ANTHROPIC_API_KEY de Supabase: nunca va en la página.
// - Lo tachado (hecho o «no lo voy a hacer») no se toca: se vuelve a poner tal cual, con su id.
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

type Bloque = { id: string; hora: string; hasta?: string | null; tipo: string; titulo: string; detalles?: string[]; motivo?: string | null; [k: string]: unknown };

const SISTEMA = `Reorganizas el día de un estudiante cuando le surge un cambio de planes. Recibes sus bloques del día
(JSON), cuáles están ya resueltos, la hora actual y el cambio que te cuenta. Devuelves el día entero llamando
una sola vez a la herramienta guardar_dia.

Reglas:
- Los bloques resueltos (hechos o descartados) se quedan exactamente igual: mismo id, hora y texto.
- Solo cambias lo que queda por delante desde la hora actual. Lo anterior pendiente puedes moverlo más tarde o quitarlo si el cambio lo pide.
- Conserva los rezos (tipo «rezo») a su hora, las comidas (tipo «comida») y el gimnasio, salvo que el cambio diga otra cosa de ellos. Si chocan con algo nuevo, mueve lo otro.
- Conserva el id de cada bloque que mantengas o muevas. Un bloque nuevo lleva id "".
- Horas en formato HH:MM de 24 h. Lo que pasa de medianoche va de 00:00 a 04:59 (el día acaba a las 5:00). "hasta" vacío si no tiene fin.
- No solapes bloques salvo los rezos, que son cortos. Deja algo de margen entre bloques si cabe.
- Escribe en español, con títulos cortos como los que ya hay. "motivo" explica en una frase por qué se movió (vacío si no se tocó).
- En "resumen" cuenta en una o dos frases qué has cambiado, hablándole de tú.`;

const HERRAMIENTA = {
  name: "guardar_dia",
  description: "Guarda el día reorganizado: todos los bloques del día (también los que no cambian) y un resumen del cambio.",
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
          required: ["id", "hora", "hasta", "tipo", "titulo", "detalles", "motivo"],
          properties: {
            id: { type: "string" },
            hora: { type: "string" },
            hasta: { type: "string" },
            tipo: { type: "string", enum: TIPOS },
            titulo: { type: "string" },
            detalles: { type: "array", items: { type: "string" } },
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

  const entrada = {
    fecha, hora_actual: ahora,
    bloques: antes.map((b) => ({ ...b, estado: hechos[b.id] === true ? "hecho" : hechos[b.id] === "saltado" ? "descartado" : "pendiente" })),
  };

  const claude = new Anthropic();   // lee ANTHROPIC_API_KEY del entorno
  let respuesta;
  try {
    respuesta = await claude.beta.messages.create({
      model: "claude-sonnet-5-5",
      max_tokens: 16000,
      output_config: { effort: "medium" },
      // Si un filtro de seguridad rechaza la petición, la API la reintenta sola con el modelo recomendado
      betas: ["server-side-fallback-2026-07-01"],
      fallbacks: "default",
      system: SISTEMA,
      tools: [HERRAMIENTA],
      tool_choice: { type: "auto" },
      messages: [{
        role: "user",
        content: `Mi día ahora mismo:\n${JSON.stringify(entrada, null, 1)}\n\nCambio de planes: ${cambio}\n\nLlama a guardar_dia con el día entero reorganizado.`,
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

  // Comprobar lo que vuelve: lo resuelto se repone tal cual; lo demás, con id único y campos válidos
  const porId = new Map(antes.map((b) => [b.id, b]));
  const usados = new Set(antes.filter((b) => resuelto(b.id)).map((b) => b.id));
  let n = antes.length;
  const nuevos: Bloque[] = [];
  for (const x of uso.input.bloques) {
    if (!x || typeof x !== "object") continue;
    if (x.id && resuelto(x.id)) continue;   // lo tachado se repone más abajo
    const hora = String(x.hora ?? ""), hasta = String(x.hasta ?? "");
    if (!HORA.test(hora) || !TIPOS.includes(x.tipo) || !String(x.titulo ?? "").trim()) continue;
    let id = String(x.id ?? "");
    if (!id || usados.has(id)) { do id = `b${++n}`; while (usados.has(id) || porId.has(id)); }
    usados.add(id);
    const viejo = porId.get(id);
    nuevos.push({
      ...(viejo ?? {}),   // conserva campos extra (p. ej. «importante») de un bloque que ya existía
      id, hora, hasta: HORA.test(hasta) ? hasta : null, tipo: x.tipo, titulo: String(x.titulo).trim().slice(0, 120),
      detalles: Array.isArray(x.detalles) ? x.detalles.map(String).filter(Boolean).slice(0, 12) : [],
      motivo: String(x.motivo ?? "").trim() || null,
    });
  }
  const dia = [...antes.filter((b) => resuelto(b.id)), ...nuevos].sort((a, b) => minutos(a.hora) - minutos(b.hora));
  if (!nuevos.length && antes.some((b) => !resuelto(b.id))) return responder({ error: "vacio", mensaje: "Claude ha devuelto un día vacío. No he guardado nada." }, 502);

  const { error: errGuardar } = await sb.from("dias").update({ bloques: dia, actualizado: new Date().toISOString() }).eq("fecha", fecha);
  if (errGuardar) return responder({ error: "guardar", mensaje: errGuardar.message }, 500);
  return responder({ ok: true, resumen: String(uso.input.resumen ?? "").slice(0, 600), bloques: dia });
});
