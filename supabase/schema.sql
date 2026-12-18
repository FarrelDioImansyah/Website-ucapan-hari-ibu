create table if not exists public.hari_ibu_messages (
  id bigint generated always as identity primary key,
  nama text not null,
  pesan text not null,
  karakter_id integer default null,
  created_at timestamptz not null default now()
);

alter table public.hari_ibu_messages
  add column if not exists queue_status text not null default 'queued',
  add column if not exists displayed_at timestamptz,
  add column if not exists completed_at timestamptz;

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
    check (queue_status in ('queued', 'displaying', 'completed')) not valid,
  add constraint hari_ibu_messages_projection_state_check
    check (
      (queue_status = 'queued'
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

create index if not exists hari_ibu_messages_queue_order_idx
  on public.hari_ibu_messages (created_at, id)
  where queue_status = 'queued';

create unique index if not exists hari_ibu_messages_active_character_idx
  on public.hari_ibu_messages (karakter_id)
  where queue_status = 'displaying';

alter table public.hari_ibu_messages enable row level security;

revoke all on table public.hari_ibu_messages from public, anon, authenticated;
revoke select (id, nama, pesan, karakter_id, created_at, queue_status, displayed_at, completed_at)
  on table public.hari_ibu_messages from public, anon, authenticated;
revoke insert (id, nama, pesan, karakter_id, created_at, queue_status, displayed_at, completed_at)
  on table public.hari_ibu_messages from public, anon, authenticated;
revoke update (id, nama, pesan, karakter_id, created_at, queue_status, displayed_at, completed_at)
  on table public.hari_ibu_messages from public, anon, authenticated;
grant insert (nama, pesan, karakter_id) on table public.hari_ibu_messages to anon;
grant select (id, nama, pesan, karakter_id, created_at) on table public.hari_ibu_messages to anon;
revoke all on sequence public.hari_ibu_messages_id_seq from public, anon, authenticated;
grant usage on sequence public.hari_ibu_messages_id_seq to anon;

drop policy if exists "Allow public message submissions" on public.hari_ibu_messages;
create policy "Allow public message submissions"
  on public.hari_ibu_messages
  for insert
  to anon
  with check (
    queue_status = 'queued'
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

notify pgrst, 'reload schema';

