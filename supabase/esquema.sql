-- Estructura de la base de datos de la app. SOLO estructura: nunca filas con datos personales.
-- Cada tabla lleva user_id y RLS (seguridad a nivel de fila): cada usuario solo ve y cambia sus filas.
-- user_id se rellena solo con auth.uid() (el usuario con sesión iniciada).

-- Plantilla de cada día de la semana: 1 = lunes … 7 = domingo
create table public.plantillas (
  user_id    uuid not null default auth.uid() references auth.users on delete cascade,
  dia_semana smallint not null check (dia_semana between 1 and 7),
  bloques    jsonb not null default '[]'::jsonb,
  comidas    jsonb not null default '[]'::jsonb,
  primary key (user_id, dia_semana)
);

-- Un día concreto (se crea copiando la plantilla o lo escribe Claude)
create table public.dias (
  user_id     uuid not null default auth.uid() references auth.users on delete cascade,
  fecha       date not null,
  bloques     jsonb not null default '[]'::jsonb,
  hechos      jsonb not null default '{}'::jsonb,   -- {"id_del_bloque": true}
  comidas     jsonb not null default '[]'::jsonb,
  nota        text  not null default '',
  tres        jsonb not null default '[]'::jsonb,   -- «Las 3 de hoy»: [{"texto": "…", "hecho": false}]
  actualizado timestamptz not null default now(),
  primary key (user_id, fecha)
);

-- «Foco de la semana»: una fila por semana, identificada por su lunes
create table public.semanas (
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  lunes   date not null check (extract(isodow from lunes) = 1),
  foco    text not null default '',
  primary key (user_id, lunes)
);

-- Casillas del día (agua, pasos…): la lista
create table public.habitos (
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  id      text not null,
  nombre  text not null,
  orden   int  not null default 0,
  activo  boolean not null default true,
  primary key (user_id, id)
);

-- Casillas marcadas cada día
create table public.habitos_dia (
  user_id  uuid not null default auth.uid() references auth.users on delete cascade,
  fecha    date not null,
  marcadas jsonb not null default '{}'::jsonb,       -- {"id_habito": true}
  primary key (user_id, fecha)
);

-- Objetivos a 6 meses
create table public.objetivos (
  user_id      uuid not null default auth.uid() references auth.users on delete cascade,
  id           text not null,
  area         text not null,
  tipo         text not null check (tipo in ('casilla', 'contador', 'peso')),
  texto        text not null,
  fecha_limite date,
  meta         numeric,          -- contador: cifra a alcanzar; peso: kilos
  paso         numeric not null default 1,
  unidad       text not null default '',
  hecho_el     date,
  cuenta       numeric not null default 0,
  orden        int not null default 0,
  primary key (user_id, id)
);

-- Registro de peso
create table public.pesos (
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  fecha   date not null,
  kg      numeric(5,2) not null check (kg between 30 and 250),
  primary key (user_id, fecha)
);

-- Plan de dieta y entreno, por secciones
create table public.plan_secciones (
  user_id   uuid not null default auth.uid() references auth.users on delete cascade,
  id        text not null,
  tipo      text not null default 'dieta',  -- dieta, entreno, compra, habitos…
  titulo    text not null,
  contenido text not null default '',
  orden     int  not null default 0,
  primary key (user_id, id)
);

-- Llamadas del negocio
create table public.llamadas (
  user_id   uuid not null default auth.uid() references auth.users on delete cascade,
  id        text not null,
  empresa   text not null,
  telefono  text not null default '',
  resultado text check (resultado in ('interesado', 'otro_dia', 'no_coge', 'no')),
  fecha     date,
  orden     int not null default 0,
  primary key (user_id, id)
);

-- Calendario: exámenes, entregas, citas… (hora y hasta pueden ir vacías: «todo el día»)
create table public.eventos (
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  id      text not null,
  fecha   date not null,
  hora    time,
  hasta   time,
  titulo  text not null,
  tipo    text not null default 'otro' check (tipo in ('examen','entrega','cita','cancelado','otro')),
  notas   text not null default '',
  actualizado timestamptz not null default now(),
  primary key (user_id, id)
);

-- Ajustes sueltos (guion de llamadas, meta semanal, límites del móvil…)
create table public.ajustes (
  user_id uuid primary key default auth.uid() references auth.users on delete cascade,
  datos   jsonb not null default '{}'::jsonb
);

-- RLS: la misma regla en todas las tablas
do $$
declare t text;
begin
  foreach t in array array['plantillas','dias','semanas','habitos','habitos_dia','objetivos','pesos','plan_secciones','llamadas','eventos','ajustes'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('create policy "solo_mis_filas" on public.%I for all to authenticated
                    using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()))', t);
    execute format('revoke all on public.%I from anon', t);
  end loop;
end $$;

-- Tacha o destacha UNA cosa del día sin reescribir el resto de la fila (la app la usa en cada tick).
-- p_valor: true, "saltado" o null (quitar). security invoker: la RLS sigue mandando.
create or replace function public.poner_hecho(p_fecha date, p_id text, p_valor jsonb)
returns void language sql security invoker set search_path = '' as $$
  update public.dias
     set hechos = case when p_valor is null or p_valor = 'null'::jsonb or p_valor = 'false'::jsonb
                       then hechos - p_id else hechos || jsonb_build_object(p_id, p_valor) end,
         actualizado = now()
   where user_id = (select auth.uid()) and fecha = p_fecha;
$$;
revoke execute on function public.poner_hecho(date, text, jsonb) from public, anon;
grant execute on function public.poner_hecho(date, text, jsonb) to authenticated;

-- Plan de entreno: una fila por rutina. ejercicios: [{"nombre","series","reps","descanso","notas"}]
create table public.rutinas (
  user_id    uuid not null default auth.uid() references auth.users on delete cascade,
  id         text not null,
  nombre     text not null,
  notas      text not null default '',
  ejercicios jsonb not null default '[]'::jsonb,
  orden      int  not null default 0,
  primary key (user_id, id)
);

-- Entrenos: uno por sesión (fuente 'hevy' = importado, 'app' = apuntado en la pantalla Gimnasio)
create table public.entrenos (
  user_id    uuid not null default auth.uid() references auth.users on delete cascade,
  id         text not null,
  fecha      date not null,
  rutina     text not null default '',   -- id de la rutina (empuje, tiron, pierna…)
  inicio     timestamptz,
  fin        timestamptz,
  notas      text not null default '',
  fuente     text not null default 'app',
  primary key (user_id, id)
);
create index entrenos_fecha on public.entrenos (user_id, fecha);

-- Ejercicios: paso de la rueda de kilos (2,5 o 1) y descanso por defecto
create table public.ejercicios (
  user_id      uuid not null default auth.uid() references auth.users on delete cascade,
  id           text not null,
  nombre       text not null,
  paso_kg      numeric(5,2) not null default 2.5,
  descanso_seg int not null default 120,
  notas        text not null default '',
  primary key (user_id, id)
);

-- Series: una fila por serie, se guarda al momento de marcarla
create table public.series (
  user_id   uuid not null default auth.uid() references auth.users on delete cascade,
  id        text not null,
  entreno   text not null,
  ejercicio text not null,               -- nombre del ejercicio
  orden     int not null default 0,      -- posición del ejercicio en el entreno
  n         int not null default 0,      -- número de serie dentro del ejercicio
  tipo      text not null default 'normal' check (tipo in ('calentamiento', 'normal', 'fallo')),
  kg        numeric(6,2),
  reps      int,
  hecha     timestamptz not null default now(),
  primary key (user_id, id),
  foreign key (user_id, entreno) references public.entrenos (user_id, id) on delete cascade
);
create index series_ejercicio on public.series (user_id, ejercicio, hecha desc);
create index series_entreno on public.series (user_id, entreno);

-- Mejor serie de cada ejercicio y día (gráficas de Progreso), sin el límite de 1000 filas
create view public.mejores_series with (security_invoker = true) as
  select s.user_id, s.ejercicio, e.fecha,
         max(s.kg * (1 + s.reps / 30.0))::numeric(7,2) as e1rm, max(s.kg) as kg_max
  from public.series s join public.entrenos e on e.user_id = s.user_id and e.id = s.entreno
  where s.tipo <> 'calentamiento' and s.kg > 0 and s.reps > 0
  group by s.user_id, s.ejercicio, e.fecha;
grant select on public.mejores_series to authenticated;

-- Agua bebida por día (ml)
create table public.agua (
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  fecha   date not null,
  ml      int not null default 0 check (ml between 0 and 20000),
  actualizado timestamptz not null default now(),
  primary key (user_id, fecha)
);
-- public.sumar_agua(p_fecha date, p_ml int, p_meta int default null) returns json: security invoker;
-- suma p_ml (puede ser negativo) y tacha la casilla ajustes.datos.agua.casilla (por defecto 'agua') al llegar a la meta
-- (p_meta; si no, ajustes.datos.agua.meta; si no, 3500), o la destacha si baja de ella. Código en la migración «mejores_series_y_meta_agua».
-- (RLS igual que el resto en rutinas, entrenos, ejercicios, series y agua)

-- Salud (Zepp → Apple Health → atajo del iPhone). Una fila por día de la app.
create table public.salud (
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  fecha date not null,
  horas_sueno numeric(4,2), profundo numeric(4,2), ligero numeric(4,2), rem numeric(4,2),
  pasos int, pulso_reposo int,
  sueno_bruto text,   -- tramos «fase|inicio|fin» tal cual llegan del atajo (para recalcular)
  actualizado timestamptz not null default now(),
  primary key (user_id, fecha)
);
-- (RLS igual que el resto)
-- Claves del atajo: solo su huella sha256, en un esquema que la API no enseña
create table privado.salud_tokens (hash text primary key, user_id uuid not null references auth.users on delete cascade, creado timestamptz not null default now());
-- public.guardar_salud(p_token text, p_datos jsonb): security definer; comprueba la clave, guarda en salud
-- (sueño hoy, pasos_ayer en el día anterior, pasos_hoy hoy guardando el mayor) y marca las casillas de sueño (>= 7 h)
-- y pasos (>= ajustes.datos.salud.tachar_pasos; si falta, meta_pasos o 10.000) del día que toque. Código completo en las migraciones «salud_y_atajo», «guardar_salud_pasos_hoy»,
-- «sueno_sin_solapes», «guardar_salud_usa_calcular_sueno», «sueno_solo_su_noche» y «guardar_salud_umbral_tachar_pasos».
-- privado.calcular_sueno(texto, fecha): solo la noche que termina ese día: una muestra cuenta si su punto medio cae entre las 18:00
-- del día anterior y las 14:00 (Madrid); las de otras noches se descartan enteras. «In Bed» y «Awake» se ignoran (ni suman ni restan).
-- Cada trocito cuenta una vez con su fase más profunda (Profundo > REM > Ligero > Dormido); solo el bloque principal (huecos de > 90 min separan bloques).
-- privado.recalcular_sueno(user_id, fecha): vuelve a calcular un día con su sueno_bruto (solo desde SQL).
