-- Ponto Certo — esquema da base de dados (Supabase / PostgreSQL)
-- Cada pessoa cria a sua conta, preenche os seus dados e os da empresa/contratante,
-- e só ela vê e altera os seus registos.
-- Correr uma vez no SQL Editor do Supabase.

-- ============ Tabelas ============
create table public.perfis (
  id uuid primary key references auth.users(id) on delete cascade,
  -- trabalhador
  nome text not null check (char_length(nome) between 1 and 120),
  funcao text check (funcao is null or char_length(funcao) <= 120),
  nif text check (nif is null or char_length(nif) <= 20),
  numero text check (numero is null or char_length(numero) <= 40),
  -- empresa ou contratante
  empresa_nome text not null check (char_length(empresa_nome) between 1 and 160),
  empresa_nif text check (empresa_nif is null or char_length(empresa_nif) <= 20),
  empresa_morada text check (empresa_morada is null or char_length(empresa_morada) <= 300),
  -- horário e pagamento
  modalidade text not null default 'jornada' check (modalidade in ('jornada','hora')),
  jornada_min int not null default 480 check (jornada_min between 0 and 1440),
  intervalo_min int not null default 60 check (intervalo_min between 0 and 600),
  dias_uteis text not null default '12345' check (dias_uteis ~ '^[0-6]{0,7}$'),
  valor_hora numeric(10,2) not null default 0 check (valor_hora >= 0),
  criado_em timestamptz not null default now(),
  atualizado_em timestamptz not null default now()
);

create table public.marcacoes (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references public.perfis(id) on delete cascade,
  data date not null,
  hora time(0) not null,
  editado boolean not null default true,
  criado_em timestamptz not null default now(),
  atualizado_em timestamptz not null default now(),
  unique (user_id, data, hora)
);

-- Histórico de alterações das marcações: só se lê; ninguém o edita nem apaga pela aplicação.
create table public.historico_marcacoes (
  id bigint generated always as identity primary key,
  marcacao_id uuid not null,
  user_id uuid not null references public.perfis(id) on delete cascade,
  acao text not null check (acao in ('criacao','edicao','remocao')),
  data_antiga date, hora_antiga time(0),
  data_nova date, hora_nova time(0),
  automatico boolean not null default false,
  alterado_em timestamptz not null default now()
);
create index on public.historico_marcacoes (user_id, alterado_em);

-- ============ Perfil criado no registo, com os dados preenchidos no formulário ============
create or replace function public.criar_perfil() returns trigger
language plpgsql security definer set search_path = public as $$
declare m jsonb := coalesce(new.raw_user_meta_data, '{}'::jsonb);
  t text;
begin
  if coalesce(trim(m->>'nome'),'') = '' or coalesce(trim(m->>'empresa_nome'),'') = '' then
    return new; -- a aplicação pede os dados depois de entrar
  end if;
  insert into perfis (id, nome, funcao, nif, numero, empresa_nome, empresa_nif, empresa_morada, modalidade, jornada_min, valor_hora)
  values (
    new.id,
    left(trim(m->>'nome'),120),
    nullif(left(trim(coalesce(m->>'funcao','')),120),''),
    nullif(left(trim(coalesce(m->>'nif','')),20),''),
    nullif(left(trim(coalesce(m->>'numero','')),40),''),
    left(trim(m->>'empresa_nome'),160),
    nullif(left(trim(coalesce(m->>'empresa_nif','')),20),''),
    nullif(left(trim(coalesce(m->>'empresa_morada','')),300),''),
    case when m->>'modalidade' = 'hora' then 'hora' else 'jornada' end,
    case when (m->>'jornada_min') ~ '^\d{1,4}$' then least((m->>'jornada_min')::int, 1440) else 480 end,
    case when (m->>'valor_hora') ~ '^\d{1,6}(\.\d{1,2})?$' then (m->>'valor_hora')::numeric else 0 end
  )
  on conflict (id) do nothing;
  return new;
exception when others then
  raise warning 'criar_perfil: %', sqlerrm;  -- nunca impedir a criação da conta
  return new;
end $$;
create trigger ao_criar_conta after insert on auth.users
  for each row execute function public.criar_perfil();

create or replace function public.perfil_antes() returns trigger
language plpgsql as $$
begin
  if tg_op = 'UPDATE' then
    new.id := old.id;
    new.criado_em := old.criado_em;
  end if;
  new.atualizado_em := now();
  return new;
end $$;
create trigger perfis_antes before insert or update on public.perfis
  for each row execute function public.perfil_antes();

-- ============ Marcações ============
-- editado = true em tudo o que não vem do botão "Registar" (registar_ponto).
create or replace function public.marcacao_antes() returns trigger
language plpgsql as $$
begin
  if tg_op = 'INSERT' then
    new.editado := coalesce(current_setting('ponto.automatico', true), '') <> '1';
    new.criado_em := now();
    new.atualizado_em := now();
    return new;
  end if;
  new.user_id := old.user_id;
  new.criado_em := old.criado_em;
  if new.data is distinct from old.data or new.hora is distinct from old.hora then
    new.editado := true;
    new.atualizado_em := now();
  else
    new.editado := old.editado;
    new.atualizado_em := old.atualizado_em;
  end if;
  return new;
end $$;
create trigger marcacoes_antes before insert or update on public.marcacoes
  for each row execute function public.marcacao_antes();

create or replace function public.marcacao_auditar() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'INSERT' then
    insert into historico_marcacoes (marcacao_id, user_id, acao, data_nova, hora_nova, automatico)
    values (new.id, new.user_id, 'criacao', new.data, new.hora, not new.editado);
    return new;
  elsif tg_op = 'UPDATE' then
    if new.data is distinct from old.data or new.hora is distinct from old.hora then
      insert into historico_marcacoes (marcacao_id, user_id, acao, data_antiga, hora_antiga, data_nova, hora_nova)
      values (new.id, new.user_id, 'edicao', old.data, old.hora, new.data, new.hora);
    end if;
    return new;
  else
    if exists (select 1 from perfis where id = old.user_id) then  -- não regista ao apagar a conta inteira
      insert into historico_marcacoes (marcacao_id, user_id, acao, data_antiga, hora_antiga)
      values (old.id, old.user_id, 'remocao', old.data, old.hora);
    end if;
    return old;
  end if;
end $$;
create trigger marcacoes_auditar after insert or update or delete on public.marcacoes
  for each row execute function public.marcacao_auditar();

-- Botão "Registar": usa a hora do servidor (Lisboa), que não pode ser alterada no telemóvel.
create or replace function public.registar_ponto() returns public.marcacoes
language plpgsql security definer set search_path = public as $$
declare
  agora timestamp := now() at time zone 'Europe/Lisbon';
  r marcacoes;
begin
  if not exists (select 1 from perfis where id = auth.uid()) then
    raise exception 'Preencha primeiro os seus dados.';
  end if;
  perform set_config('ponto.automatico', '1', true);
  insert into marcacoes (user_id, data, hora)
  values (auth.uid(), agora::date, date_trunc('minute', agora)::time)
  on conflict (user_id, data, hora) do nothing
  returning * into r;
  perform set_config('ponto.automatico', '', true);
  if r.id is null then raise exception 'Já existe uma marcação neste minuto.'; end if;
  return r;
end $$;

-- "Apagar a minha conta" (RGPD): apaga a conta e todos os dados dessa pessoa.
create or replace function public.apagar_conta() returns void
language plpgsql security definer set search_path = public, auth as $$
begin
  if auth.uid() is null then raise exception 'Sessão em falta.'; end if;
  delete from auth.users where id = auth.uid();
end $$;

-- ============ Segurança: cada pessoa só vê e altera o que é seu ============
alter table public.perfis enable row level security;
alter table public.marcacoes enable row level security;
alter table public.historico_marcacoes enable row level security;

create policy "perfil próprio: ver" on public.perfis for select to authenticated using (id = auth.uid());
create policy "perfil próprio: criar" on public.perfis for insert to authenticated with check (id = auth.uid());
create policy "perfil próprio: alterar" on public.perfis for update to authenticated
  using (id = auth.uid()) with check (id = auth.uid());

create policy "marcações próprias: ver" on public.marcacoes for select to authenticated using (user_id = auth.uid());
create policy "marcações próprias: criar" on public.marcacoes for insert to authenticated with check (user_id = auth.uid());
create policy "marcações próprias: alterar" on public.marcacoes for update to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy "marcações próprias: remover" on public.marcacoes for delete to authenticated using (user_id = auth.uid());

create policy "histórico próprio: ver" on public.historico_marcacoes for select to authenticated using (user_id = auth.uid());

revoke all on public.perfis, public.marcacoes, public.historico_marcacoes from anon, authenticated;
grant select, insert, update on public.perfis to authenticated;
grant select, insert (data, hora), update (data, hora), delete on public.marcacoes to authenticated;
grant select on public.historico_marcacoes to authenticated;
revoke execute on function public.registar_ponto(), public.apagar_conta() from anon, public;
grant execute on function public.registar_ponto(), public.apagar_conta() to authenticated;
