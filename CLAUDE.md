# App personal: Hoy · Semana · Objetivos · Plan · Progreso

App web instalable en el móvil (PWA, «aplicación web progresiva») que une «Mi día», «Mis objetivos» y el plan de dieta y entreno de un estudiante de 1º de ASIR. Se usa sobre todo en el móvil.

## Cómo trabajar con el usuario
- En español: código (nombres), comentarios y respuestas al usuario. La INTERFAZ de la app va en inglés británico (menús, botones, fechas «Thursday 17 December», avisos);
  los datos del usuario (bloques, comidas, objetivos…) se quedan en español, tal cual. Ojo con los apóstrofos (what's) dentro de cadenas con comillas simples.
- Es su primer proyecto: explica cada decisión y cada comando antes de ejecutarlo. Ninguna sigla sin explicar.
- Trabaja por fases y para al final de cada una para que pruebe en el móvil.
- Avisa y espera su «sí» antes de crear servicios (Supabase, GitHub) y antes de cada `git push` (publica).

## Regla de oro: el repositorio es PÚBLICO
Ningún dato personal en el código: dieta, objetivos, plantillas, horarios, casillas, empresas, teléfonos, guion de llamadas.
Todo eso vive solo en Supabase. Si una tabla está vacía, la app muestra un estado vacío, nunca datos de ejemplo.
Antes de cada `git push`, busca textos personales en la carpeta.

## Tecnología
- HTML + CSS + JavaScript (módulos), sin framework ni compilación. Supabase JS desde CDN (jsdelivr).
- Supabase (proyecto «app-personal»): PostgreSQL + inicio de sesión con correo y contraseña. Registros nuevos desactivados.
- RLS (seguridad a nivel de fila) en todas las tablas: `user_id = auth.uid()`. Nunca desactivarlo.
- Publicación: GitHub Pages. Rutas siempre relativas (`./`), la app vive en `/app-personal/`.
- Copia local en `localStorage` + cola de cambios pendientes si no hay conexión.

## Estructura
- `index.html`, `css/estilos.css`, `manifest.json`, `sw.js` (service worker: caché para abrir sin conexión), `iconos/`
- `js/config.js` URL y clave publishable (pública por diseño) · `js/datos.js` única capa que habla con Supabase
- `js/fechas.js` fechas · `js/app.js` arranque y pestañas · `js/hoy.js`, `js/calendario.js`, `js/semana.js`, `js/objetivos.js`, `js/plan.js`, `js/progreso.js`
- `js/resumen.js` plan de cualquier día y «lo importante» · `js/grafica.js` gráficas SVG · `js/ui.js` utilidades de pantalla
- `supabase/esquema.sql` estructura de tablas y RLS (sin filas)
- `servidor.ps1` servidor local: `powershell -ExecutionPolicy Bypass -File servidor.ps1` → http://localhost:8000

## Reglas de la app
- El día cambia a las 5:00: un bloque a las 00:30 pertenece al día anterior.
- Al crear un día desde su plantilla, los bloques `tipo: rezo` llamados Fajr, Dhuhr, Asr, Maghrib o Isha cogen la hora de la tabla
  `rezos` (clave `user_id` + `fecha`; columnas `fajr`…`isha`, time) de ese día. Los días ya creados no se tocan.
- Al tachar el bloque actual: si lo siguiente empieza en más de 2 min, «Hecho. Te sobran X minutos» con «Empezar lo siguiente ya»
  (cambia su `hora` a la actual y guarda) o «Descanso» (solo en el dispositivo). No se adelantan los rezos ni los bloques cuyo título
  empieza por un texto de `ajustes.datos.hora_fija` (lista en Supabase: así ningún nombre personal va en el código).
- Bloque central: el primer bloque SIN tachar cuya hora ya pasó; si no hay ninguno, lo siguiente que toca.
  «Hecho · te sobran…» solo sale si lo último empezado está tachado y no queda nada anterior pendiente.
- Las flechas ‹ › del título y tocar una fila de «Tu día» solo cambian lo que se ve en el centro (el circulito de la fila marca hecho).
  Desmarcar lo último completado vuelve a ello y deshace «Empezar lo siguiente ya» (se recuerda en el dispositivo).
  Tachar o destachar siempre devuelve el centro a la regla de arriba.
- Enlace directo: `?vista=calendario` abre el Calendario (vale cualquier pestaña); con `&dia=AAAA-MM-DD`, ese día. Se quita de la dirección al entrar.
- Las ‹ › junto a la fecha (arriba de Hoy) cambian de día. Mirar otro día no crea su fila: se crea (con `crear`, que no pisa) al tocar algo.
- Guardar sin pisar a Claude: un tick va por la función `poner_hecho(p_fecha, p_id, p_valor)` (solo cambia esa clave de `hechos`);
  bloques, comidas y «las 3» se vuelven a leer de Supabase justo antes de guardar y se guarda solo esa columna (`cambiarDia` en `hoy.js`).
  Hoy se relee al volver a la pestaña y cada 3 minutos.
- Casillas del día: se gana el día con el 80 % de las casillas activas, redondeando hacia arriba (se calcula solo;
  `ajustes.datos.casillas_para_ganar` ya no se usa). Una casilla que sobra se desactiva (`activo = false`), no se borra.
- «No lo voy a hacer»: `hechos[id] = "saltado"` (gris, no cuenta en el % del día y deja de estar pendiente). Lo hecho es `true`.
  Al montar el día por la noche, un bloque con `"saltado"` es uno que se descartó: no lo cuentes como hecho.
- «Las 3 de hoy» pueden llevar `"bloque": "<id>"`: al tachar ese bloque se marcan Hecho solas (y vuelven a Pendiente al destacharlo).
- «Lo importante» de un día (tarjeta Mañana, Calendario, Semana) está en `js/resumen.js`: estudio y negocio sí; comida y rezo no;
  el resto si el título lleva gimnasio, examen, llamar, cita… o una palabra de `ajustes.datos.importantes`. Un bloque puede
  forzarlo con `"importante": true/false`.
- `sw.js` usa «primero la red» sin caché del navegador: los cambios de archivos se ven solos. Sube `VERSION` solo si cambias `sw.js`; al detectarlo, la app se recarga sola una vez.
  Al abrir una página, solo la app (`/app-personal/`, `index.html`) recibe `index.html`; las demás (`prototipo.html`) se piden tal cual.
- Estilos: `[hidden]` lleva `display: none !important`; no lo quites (si no, `display: grid/flex` anula `hidden`).
- Diseño «V3 · estudio» (el de `prototipo.html`): fondo casi negro, blancos y grises; cereza SOLO en detalles (puntos, ✓, flechas, numeración, lo que sube).
  Colores solo con las variables de `:root` (nada de colores sueltos). Títulos y números en Bricolage Grotesque (`var(--serif)`; MAYÚSCULAS solo en los titulares grandes
  y los ejercicios del entreno; los títulos de sección, en minúscula normal), texto en Inter (`var(--sans)`); contadores con `tabular-nums`. Esquinas de 4 px (`var(--r)`), separadores de 1 px, grano suave (`.grano`), títulos de tarjeta numerados /01, /02 (contador CSS).
  Botón principal (`.boton.principal-b`, `.btn.main`): rectángulo gris oscuro con un cuadradito cereza con la flecha. Cabecera: «+ ciudad · hora en directo (GMT+1)»
  (ciudad en `ajustes.datos.ciudad`). Las pruebas que leen `innerText` ven los titulares grandes en mayúsculas: usa `textContent`. Móvil: una columna y pestañas abajo; desde 900 px pestañas en la cabecera; desde 1100 px «Tu día» a la izquierda.
  Movimiento (`js/movimiento.js`, skill Design Motion Principles): solo transform, opacity y filter; 150–300 ms por pieza, curvas propias.
  La entrada se repite al volver a una pestaña (es la transición entre pestañas), nunca al repintar. Tachar un bloque o casilla y marcar una serie
  llevan la clase `recien` una sola pintada. Respeta `prefers-reduced-motion` (este Windows lo tiene activado: en las pruebas, emúlalo con CDP). Iconos SVG. Números con `num()`.

## Probar sin navegador
VS Code lleva un motor de Node.js: `ELECTRON_RUN_AS_NODE=1 "<carpeta de VS Code>/Code.exe" --check archivo.js`.
Para probar una pestaña, cópiala a la carpeta temporal con un `datos.js` falso (datos de prueba) y un `package.json`
con `{"type":"module"}`; nunca metas datos de prueba personales en el repositorio.
Capturas: Chrome sin ventana (`chrome.exe --headless=new --screenshot`) con perfil temporal; para 390 px, mete la app en un iframe de 390 px.

## Escribir o cambiar el día desde el chat (conector de Supabase, `execute_sql`)
Tu `user_id`: `select id from auth.users where email = '<correo del usuario>';`
Como SQL directo no tiene sesión, pon siempre `user_id` a mano.

Tabla `dias` (clave `user_id` + `fecha`): `bloques` jsonb, `hechos` jsonb `{"id": true}` (bloques y comidas), `comidas` jsonb, `nota` text,
`tres` jsonb («Las 3 de hoy», máximo 3): `[{"texto":"…","estado":"pendiente","hecho":false,"bloque":"b3"}]` (`estado`: `pendiente` | `en_curso` | `hecho`; `bloque` opcional).
`hechos`: `{"b3": true, "b5": "saltado"}`. Para tachar uno desde SQL (`poner_hecho` necesita sesión, así que aquí no vale):
`update dias set hechos = hechos || '{"b3": true}'::jsonb where user_id = '<uid>' and fecha = '…';`
Tabla `eventos` (clave `user_id` + `id`, pestaña Calendario): `fecha` date, `hora`/`hasta` time o `null` (= todo el día), `titulo`, `notas`,
`tipo`: `examen` | `entrega` | `cita` | `cancelado` | `otro`; `hecho` boolean (sale tachado; se marca desde el Calendario).
Los exámenes salen con cuenta atrás en «Próximas dos semanas». Cada día del Calendario enseña su plan resumido (tabla `dias`; días futuros sin fila, su plantilla).
Tabla `semanas` (clave `user_id` + `lunes`, siempre un lunes): `foco` text («Foco de la semana»).
Tabla `plantillas` (clave `user_id` + `dia_semana`, 1 = lunes … 7 = domingo): `bloques`, `comidas`.
Bloque: `{"id":"b1","hora":"10:50","hasta":"12:35","tipo":"tu","titulo":"Gimnasio: Pierna B","detalles":["…"],"motivo":"…"}`
- `tipo`: `estudio` | `comida` | `rezo` | `tu` | `negocio`. `hasta` y `motivo` pueden ser `null`. Ordénalos por hora (00:00–04:59 van al final).
- `id` único dentro del día; si cambias un bloque, conserva su `id` para no perder si estaba hecho.
Comida: `{"id":"c1","hora":"12:45","titulo":"Desayuno grande","texto":"…","kcal":760,"proteina":47}` (`id` distinto de los de bloques)

Sustituir el día entero:
```sql
insert into dias (user_id, fecha, bloques, comidas) values ('<uid>', '2026-12-14', '[…]'::jsonb, '[…]'::jsonb)
on conflict (user_id, fecha) do update set bloques = excluded.bloques, comidas = excluded.comidas, actualizado = now();
```
Crear el día desde su plantilla (`isodow`: 1 = lunes):
```sql
insert into dias (user_id, fecha, bloques, comidas)
select user_id, date '2026-12-14', bloques, comidas from plantillas
where user_id = '<uid>' and dia_semana = extract(isodow from date '2026-12-14')
on conflict (user_id, fecha) do nothing;
```
Tabla `objetivos` (clave `user_id` + `id`): `area` (`fisico` | `negocio` | `estudios` | `habitos` salen siempre en Objetivos; `semana` = objetivos
de la semana, salen en Semana si `fecha_limite` cae en esa semana: pon el domingo), `tipo` (`casilla` | `contador` | `peso`), `texto`,
`meta` (cifra o kilos), `paso` (lo que suma cada +), `unidad`, `cuenta`, `fecha_limite`, `hecho_el` (fecha o null), `orden`.
Tabla `plan_secciones` (clave `user_id` + `id`): `tipo` (`dieta` sale en Plan › Comidas; `entreno` en Plan › Entreno), `titulo`, `contenido`
(texto; las líneas que empiezan por «- » salen como lista), `orden`.
Tabla `rutinas` (clave `user_id` + `id`): `nombre` (si sale en el título de un bloque de hoy, Plan marca «Hoy toca»), `notas`, `orden`,
`ejercicios` `[{"nombre":"…","series":4,"reps":"6-8","descanso":"2 min","notas":null}]`.
Tabla `entrenos` (clave `user_id` + `id`): `fecha`, `rutina` (id de la rutina), `inicio`, `fin`, `fuente` (`hevy` importado | `app`).
Tabla `series` (clave `user_id` + `id`): `entreno`, `ejercicio` (nombre), `orden`, `n`, `tipo` (`calentamiento` | `normal` | `fallo`), `kg` (null = sin peso), `reps`, `hecha`.
Tabla `ejercicios` (clave `user_id` + `id`): `nombre`, `paso_kg` (paso de la rueda: 2,5 o 1), `descanso_seg`. Vista `mejores_series` (mejor serie por ejercicio y día) para Progreso.
Pantalla Gimnasio (`js/gimnasio.js`, `#gimnasio`, sin botón en las pestañas): se entra desde Hoy (bloque de gimnasio) o Plan. Todos los ejercicios en una lista
(/01 NOMBRE) con filas Serie · Anterior · kg · Reps · ✓, «+ Añadir serie» y «+ Añadir ejercicio» (buscador; uno nuevo se crea en `ejercicios`); se hacen en el orden que quieras.
Vacío = lo de la última vez (sale en gris). El ✓ guarda la serie al momento; quitarlo la borra; cambiar kg o reps de una marcada la vuelve a guardar (mismo id).
Tocar el número de la serie: normal / calentamiento / al fallo / quitar. Barra fija arriba (duración, kg, series, Terminar) y descanso en una barra fina abajo.
El entreno a medias se recuerda en el dispositivo. «Salir» pregunta Pausar / Terminar y guardar / Descartar (borra el entreno en Supabase
y quita de la cola sus series pendientes; si aun así llega una serie de un entreno que ya no existe, error 23503, la cola la descarta sin avisar). Descanso: el `descanso` de la rutina si lo tiene, si no `ejercicios.descanso_seg` (calentamiento, máx. 60 s).
Calendario del gimnasio (`js/calgym.js`, arriba de Progreso y en Plan › Entreno): vista de año; día con un entreno terminado (`fin`) relleno en cereza,
empezado o en pausa (sin `fin`) solo con el borde cereza; las cifras cuentan solo los terminados:
días del año, racha de semanas seguidas (la semana en curso no la rompe) y días de esta semana; tocar un día abre su entreno.
Se recarga solo con los eventos `entreno-empezado` y `entreno-terminado` (los lanza el gimnasio al empezar, terminar o descartar).
Tabla `agua` (clave `user_id` + `fecha`): `ml`. Se suma con `sumar_agua(p_fecha, p_ml, p_meta)`, que tacha la casilla del agua al llegar a la meta:
3,5 L, o 4 L si el día tiene un bloque de gimnasio (título con gimnasio/gym/entreno o el nombre de una rutina). Se cambian con `ajustes.datos.agua` (`meta`, `meta_gimnasio`, `casilla`).
Tabla `pesos` (clave `user_id` + `fecha`): `kg` (30–250).
Tabla `salud` (clave `user_id` + `fecha`): `horas_sueno`, `profundo`, `ligero`, `rem` (horas), `pasos`, `pulso_reposo`. La escribe el atajo del iPhone
con la función `guardar_salud(p_token, p_datos)` (el sueño se calcula en `privado.calcular_sueno`: solo muestras de la noche que termina ese día (punto medio entre las 18:00 del día anterior y las 14:00; las de otras noches se descartan),
sin «In Bed» ni «Awake», sin solapes ni duplicados y solo el bloque principal;
los tramos se guardan en `salud.sueno_bruto` y `privado.recalcular_sueno(uid, fecha)` rehace un día; `pasos_ayer` va al día anterior; `pasos_hoy` a hoy, guardando el mayor, y tacha «pasos» de hoy al llegar a la meta) (clave en `privado.salud_tokens`, solo su huella). Hoy enseña «Día ligero» (< 6 h),
«normal» (6–7 h) o «completo» (≥ 7 h). Ids y metas de las casillas que marca: `ajustes.datos.salud` (`casilla_sueno`, `casilla_pasos`, `horas`, `tachar_pasos`; por defecto `sueno`, `pasos`, 7 h y, para los pasos, `meta_pasos` o 10.000).
Pasos: tira con barra bajo la fecha de Hoy (`pasosDia`; si hoy no hay o son 0, los de ayer con «yesterday») y tarjeta «Steps» en Progreso, con la meta a trazos
(opción `meta` de `grafica.js`). Filtro propio `pasos != null`, aparte del del sueño. Hoy va en la gráfica, pero no en la media de 7 días; en «X of N days» solo si ya llegó a la meta.
Dos cifras distintas en `ajustes.datos.salud`: `meta_pasos` (10.000) es la que se enseña (`metaPasos(ajustes)` en `resumen.js`);
`tachar_pasos` (9.000) es solo el umbral con el que `guardar_salud` tacha la casilla. No las mezcles. Una cifra `data-contar` con separador de miles lleva además `data-miles`.

«Habla con tu app» (Hoy, sustituye a «Cambio de planes»; la función vieja `cambio-de-planes` ya no se usa): chat con la Edge Function
`supabase/functions/asistente` (verify_jwt, lee y escribe con la sesión). Claude `claude-haiku-5-5`, sin pensar, máx. 1500 tokens por respuesta,
6 llamadas a herramientas por mensaje y solo los últimos 10 mensajes. Contesta siempre en inglés, pero los datos que crea (títulos, comidas) van en español. Conversación en la tabla `chat_mensajes` (`conversacion`, `rol` usuario|asistente,
`texto`, `entrada`/`salida` = tokens para el gasto del mes, `propuesta` jsonb, `estado` pendiente|aplicada|cancelada|fallida); «Nueva conversación» = otro id.
La app manda la hora actual, hoy y el día que se está viendo. Nada se guarda sin «Aplicar»: lo que Claude cambia se simula y queda como propuesta
(resumen legible + pasos); `{aplicar: id}` repite los pasos sobre los datos de ese momento y `{cancelar: id}` la descarta. Tras aplicar, Hoy se relee.
Reglas del servidor (`reglas.ts`, probadas fuera con Node): lo tachado no se cambia ni se destacha; rezos a su hora; comidas con cantidades, kcal y proteína;
una comida se cambia entera (título y detalles del bloque + su entrada de «Comidas de hoy», emparejadas por la hora, ±45 min);
si un bloque se mueve, los siguientes que se pisen se empujan detrás (lo tachado y los rezos no se mueven, y la comida va con su bloque).
Las reglas personales (dieta…) están en `ajustes.datos.asistente.reglas`, nunca en el código.
La clave es el secreto `ANTHROPIC_API_KEY` de Supabase (nunca en la página); si falta, el chat lo dice. Secreto opcional `DUENO_ID` (uid permitido).
Se publica con el conector (deploy_edge_function), no hay CLI de Supabase en este equipo.

Añadir un bloque al final: `update dias set bloques = bloques || '[{…}]'::jsonb, actualizado = now() where user_id = '<uid>' and fecha = '…';`
No borres bloques marcados como hechos (`hechos`) sin avisar al usuario.

## Prototipo de estilo
`prototipo.html` (aparte, no enlazado desde la app): donde se probó el estilo V3, que ya usa la app.
Lee datos reales con la sesión pero NO escribe en Supabase (lo marcado vive en `localStorage`, claves `proto:`). La ciudad de la cabecera: `ajustes.datos.ciudad`.

## Fases
1. Inicio de sesión + Hoy, publicada · 2. Semana y Plan · 3. Objetivos y Progreso · 4. Migrar datos de las páginas viejas de Claude.
