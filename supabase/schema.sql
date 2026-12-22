create table if not exists public.hari_ibu_messages (
  id bigint generated always as identity primary key,
  nama text not null,
  pesan text not null,
  karakter_id integer default null,
  created_at timestamptz not null default now()
);

alter table public.hari_ibu_messages
  add column if not exists queue_status text not null default 'pending',
  add column if not exists displayed_at timestamptz,
  add column if not exists completed_at timestamptz,
  add column if not exists moderated_at timestamptz,
  add column if not exists display_requested_at timestamptz;

alter table public.hari_ibu_messages
  alter column queue_status set default 'pending';

alter table public.hari_ibu_messages
  drop constraint if exists hari_ibu_messages_nama_check,
  drop constraint if exists hari_ibu_messages_nama_length_check,
  drop constraint if exists hari_ibu_messages_pesan_check,
  drop constraint if exists hari_ibu_messages_pesan_length_check,
  drop constraint if exists hari_ibu_messages_karakter_id_check,
  drop constraint if exists hari_ibu_messages_karakter_id_range_check,
  drop constraint if exists hari_ibu_messages_queue_status_check,
  drop constraint if exists hari_ibu_messages_projection_state_check;

alter table public.hari_ibu_messages
  add constraint hari_ibu_messages_nama_length_check
    check (char_length(btrim(nama)) between 1 and 8) not valid,
  add constraint hari_ibu_messages_pesan_length_check
    check (char_length(btrim(pesan)) between 1 and 60) not valid,
  add constraint hari_ibu_messages_karakter_id_range_check
    check (karakter_id is null or karakter_id between 1 and 4) not valid,
  add constraint hari_ibu_messages_queue_status_check
    check (queue_status in ('pending', 'queued', 'rejected', 'displaying', 'completed')) not valid,
  add constraint hari_ibu_messages_projection_state_check
    check (
      (queue_status in ('pending', 'queued', 'rejected')
        and (karakter_id is null or karakter_id between 1 and 4)
        and displayed_at is null
        and completed_at is null)
      or (queue_status = 'displaying'
        and karakter_id is not null
        and karakter_id between 1 and 4
        and displayed_at is not null
        and completed_at is null)
      or (queue_status = 'completed'
        and karakter_id is not null
        and karakter_id between 1 and 4
        and displayed_at is not null
        and completed_at is not null)
    ) not valid;

create index if not exists hari_ibu_messages_pending_idx
  on public.hari_ibu_messages (created_at desc, id desc)
  where queue_status = 'pending';

create index if not exists hari_ibu_messages_queue_order_idx
  on public.hari_ibu_messages (created_at, id)
  where queue_status = 'queued';

create index if not exists hari_ibu_messages_featured_idx
  on public.hari_ibu_messages (display_requested_at desc, id desc)
  where queue_status = 'queued' and display_requested_at is not null;

create unique index if not exists hari_ibu_messages_active_character_idx
  on public.hari_ibu_messages (karakter_id)
  where queue_status = 'displaying';

alter table public.hari_ibu_messages enable row level security;

revoke all on table public.hari_ibu_messages from public, anon, authenticated;
revoke select (id, nama, pesan, karakter_id, created_at, queue_status, displayed_at, completed_at, moderated_at, display_requested_at)
  on table public.hari_ibu_messages from public, anon, authenticated;
revoke insert (id, nama, pesan, karakter_id, created_at, queue_status, displayed_at, completed_at, moderated_at, display_requested_at)
  on table public.hari_ibu_messages from public, anon, authenticated;
revoke update (id, nama, pesan, karakter_id, created_at, queue_status, displayed_at, completed_at, moderated_at, display_requested_at)
  on table public.hari_ibu_messages from public, anon, authenticated;
grant insert (nama, pesan, karakter_id) on table public.hari_ibu_messages to anon;
grant select on table public.hari_ibu_messages to anon;
revoke all on sequence public.hari_ibu_messages_id_seq from public, anon, authenticated;
grant usage on sequence public.hari_ibu_messages_id_seq to anon;

drop policy if exists "Allow public message submissions" on public.hari_ibu_messages;
create policy "Allow public message submissions"
  on public.hari_ibu_messages
  for insert
  to anon
  with check (
    queue_status = 'pending'
    and karakter_id between 1 and 4
    and displayed_at is null
    and completed_at is null
  );

drop policy if exists "Public can read queued messages" on public.hari_ibu_messages;
create policy "Public can read queued messages"
  on public.hari_ibu_messages
  for select
  to anon
  using (queue_status = 'queued');

drop policy if exists "Projection account can read messages" on public.hari_ibu_messages;
drop policy if exists "Projection account can update queue state" on public.hari_ibu_messages;

drop function if exists public.admin_list_messages(text);
create or replace function public.admin_list_messages(p_password text)
returns table (
  id bigint,
  nama text,
  pesan text,
  karakter_id integer,
  queue_status text,
  created_at timestamptz,
  moderated_at timestamptz,
  display_requested_at timestamptz
)
language plpgsql
security definer
set search_path = public
as $$
#variable_conflict use_column
begin
  if coalesce(p_password, '') <> 'lzy123' then
    raise exception 'Password admin salah.' using errcode = '42501';
  end if;

  return query
  select
    m.id,
    m.nama,
    m.pesan,
    m.karakter_id,
    m.queue_status,
    m.created_at,
    m.moderated_at,
    m.display_requested_at
  from public.hari_ibu_messages as m
  order by
    case m.queue_status
      when 'pending' then 0
      when 'queued' then 1
      when 'rejected' then 2
      else 3
    end,
    coalesce(m.display_requested_at, m.moderated_at, m.created_at) desc,
    m.id desc;
end;
$$;

drop function if exists public.admin_moderate_message(text, bigint, text);
create or replace function public.admin_moderate_message(
  p_password text,
  p_id bigint,
  p_decision text
)
returns table (
  id bigint,
  nama text,
  pesan text,
  karakter_id integer,
  queue_status text,
  created_at timestamptz,
  moderated_at timestamptz,
  display_requested_at timestamptz
)
language plpgsql
security definer
set search_path = public
as $$
#variable_conflict use_column
begin
  if coalesce(p_password, '') <> 'lzy123' then
    raise exception 'Password admin salah.' using errcode = '42501';
  end if;

  if p_decision not in ('queued', 'rejected', 'pending') then
    raise exception 'Status moderasi tidak valid.' using errcode = '22023';
  end if;

  return query
  update public.hari_ibu_messages as m
  set
    queue_status = p_decision,
    moderated_at = case when p_decision = 'pending' then null else now() end,
    display_requested_at = case when p_decision = 'queued' then m.display_requested_at else null end,
    displayed_at = null,
    completed_at = null
  where m.id = p_id
    and m.queue_status in ('pending', 'queued', 'rejected')
  returning
    m.id,
    m.nama,
    m.pesan,
    m.karakter_id,
    m.queue_status,
    m.created_at,
    m.moderated_at,
    m.display_requested_at;
end;
$$;

drop function if exists public.admin_feature_message(text, bigint);
create or replace function public.admin_feature_message(
  p_password text,
  p_id bigint
)
returns table (
  id bigint,
  nama text,
  pesan text,
  karakter_id integer,
  queue_status text,
  created_at timestamptz,
  moderated_at timestamptz,
  display_requested_at timestamptz
)
language plpgsql
security definer
set search_path = public
as $$
#variable_conflict use_column
begin
  if coalesce(p_password, '') <> 'lzy123' then
    raise exception 'Password admin salah.' using errcode = '42501';
  end if;

  return query
  update public.hari_ibu_messages as m
  set
    queue_status = 'queued',
    moderated_at = coalesce(m.moderated_at, now()),
    display_requested_at = now(),
    displayed_at = null,
    completed_at = null
  where m.id = p_id
    and m.queue_status in ('pending', 'queued', 'rejected')
  returning
    m.id,
    m.nama,
    m.pesan,
    m.karakter_id,
    m.queue_status,
    m.created_at,
    m.moderated_at,
    m.display_requested_at;
end;
$$;

revoke all on function public.admin_list_messages(text) from public, anon, authenticated;
revoke all on function public.admin_moderate_message(text, bigint, text) from public, anon, authenticated;
revoke all on function public.admin_feature_message(text, bigint) from public, anon, authenticated;
grant execute on function public.admin_list_messages(text) to anon, authenticated;
grant execute on function public.admin_moderate_message(text, bigint, text) to anon, authenticated;
grant execute on function public.admin_feature_message(text, bigint) to anon, authenticated;

create table if not exists public.projection_settings (
  id integer primary key check (id = 1),
  batch_duration_seconds real not null default 30 check (batch_duration_seconds between 1 and 600),
  spawn_interval_seconds real not null default 2 check (spawn_interval_seconds between 0 and 30),
  text_stroke_px real not null default 1.5 check (text_stroke_px between 0 and 9),
  font_scale real not null default 1.0 check (font_scale between 0.5 and 2.0),
  updated_at timestamptz not null default now()
);

insert into public.projection_settings (id)
values (1)
on conflict (id) do nothing;

alter table public.projection_settings enable row level security;

revoke all on table public.projection_settings from public, anon, authenticated;

drop policy if exists "Allow anon read projection settings" on public.projection_settings;
create policy "Allow anon read projection settings"
  on public.projection_settings
  for select
  to anon
  using (id = 1);

grant select (id, batch_duration_seconds, spawn_interval_seconds, text_stroke_px, font_scale)
  on public.projection_settings
  to anon;

create or replace function public.admin_get_projection_settings(p_password text)
returns table (
  id integer,
  batch_duration_seconds real,
  spawn_interval_seconds real,
  text_stroke_px real,
  font_scale real,
  updated_at timestamptz
)
language plpgsql
security definer
set search_path = public
as $$
#variable_conflict use_column
begin
  if coalesce(p_password, '') <> 'lzy123' then
    raise exception 'Password admin salah.' using errcode = '42501';
  end if;

  insert into public.projection_settings (id)
  values (1)
  on conflict (id) do nothing;

  return query
  select
    s.id,
    s.batch_duration_seconds,
    s.spawn_interval_seconds,
    s.text_stroke_px,
    s.font_scale,
    s.updated_at
  from public.projection_settings as s
  where s.id = 1;
end;
$$;

create or replace function public.admin_update_projection_settings(
  p_password text,
  p_batch_duration_seconds real,
  p_spawn_interval_seconds real,
  p_text_stroke_px real,
  p_font_scale real
)
returns table (
  id integer,
  batch_duration_seconds real,
  spawn_interval_seconds real,
  text_stroke_px real,
  font_scale real,
  updated_at timestamptz
)
language plpgsql
security definer
set search_path = public
as $$
#variable_conflict use_column
begin
  if coalesce(p_password, '') <> 'lzy123' then
    raise exception 'Password admin salah.' using errcode = '42501';
  end if;

  if p_batch_duration_seconds is null or p_batch_duration_seconds < 1 or p_batch_duration_seconds > 600 then
    raise exception 'Durasi tampil harus antara 1 sampai 600 detik.' using errcode = '22023';
  end if;

  if p_spawn_interval_seconds is null or p_spawn_interval_seconds < 0 or p_spawn_interval_seconds > 30 then
    raise exception 'Jeda pergantian harus antara 0 sampai 30 detik.' using errcode = '22023';
  end if;

  if p_text_stroke_px is null or p_text_stroke_px < 0 or p_text_stroke_px > 9 then
    raise exception 'Ketebalan stroke harus antara 0 sampai 9 px.' using errcode = '22023';
  end if;

  if p_font_scale is null or p_font_scale < 0.5 or p_font_scale > 2.0 then
    raise exception 'Skala font harus antara 0.5 sampai 2.0.' using errcode = '22023';
  end if;

  return query
  insert into public.projection_settings as s (
    id,
    batch_duration_seconds,
    spawn_interval_seconds,
    text_stroke_px,
    font_scale,
    updated_at
  )
  values (
    1,
    p_batch_duration_seconds,
    p_spawn_interval_seconds,
    p_text_stroke_px,
    p_font_scale,
    now()
  )
  on conflict (id) do update
  set
    batch_duration_seconds = excluded.batch_duration_seconds,
    spawn_interval_seconds = excluded.spawn_interval_seconds,
    text_stroke_px = excluded.text_stroke_px,
    font_scale = excluded.font_scale,
    updated_at = now()
  returning
    s.id,
    s.batch_duration_seconds,
    s.spawn_interval_seconds,
    s.text_stroke_px,
    s.font_scale,
    s.updated_at;
end;
$$;

revoke all on function public.admin_get_projection_settings(text) from public, anon, authenticated;
revoke all on function public.admin_update_projection_settings(text, real, real, real, real) from public, anon, authenticated;
grant execute on function public.admin_get_projection_settings(text) to anon, authenticated;
grant execute on function public.admin_update_projection_settings(text, real, real, real, real) to anon, authenticated;

notify pgrst, 'reload schema';
