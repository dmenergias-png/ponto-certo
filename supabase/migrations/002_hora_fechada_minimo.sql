-- Ponto Certo — modalidade por hora: hora fechada e mínimo de horas por dia.
-- hora_fechada: os minutos acima da tolerância contam como mais 1 hora;
--               até à tolerância não contam (ex.: tolerância 15 → 3h15 = 3h, 3h16 = 4h).
-- minimo_min:   num dia com trabalho, se as horas ficarem abaixo deste mínimo, paga-se o mínimo.
-- Correr uma vez no SQL Editor do Supabase, depois do 001.
alter table public.perfis
  add column if not exists hora_fechada boolean not null default false,
  add column if not exists tolerancia_min smallint not null default 15 check (tolerancia_min between 0 and 59),
  add column if not exists minimo_min smallint not null default 0 check (minimo_min between 0 and 1440);
