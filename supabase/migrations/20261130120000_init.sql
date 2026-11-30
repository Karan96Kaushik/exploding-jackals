-- Exploding Kittens tables.
-- The service role (Lambda) is the only writer. Clients read projections with RLS.
-- game_states.full_state holds the deck order and every hand. It has no select policy.

create extension if not exists pgcrypto;

create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  display_name text not null check (char_length(display_name) between 1 and 20),
  created_at timestamptz not null default now()
);

create table public.rooms (
  id uuid primary key default gen_random_uuid(),
  code text not null unique,
  host_id uuid not null references public.profiles (id),
  status text not null check (status in ('lobby', 'playing', 'finished')),
  version integer not null default 1,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.room_players (
  room_id uuid not null references public.rooms (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  display_name text not null check (char_length(display_name) between 1 and 20),
  seat integer not null check (seat between 0 and 4),
  joined_at timestamptz not null default now(),
  primary key (room_id, user_id)
);

create table public.game_states (
  game_id uuid primary key default gen_random_uuid(),
  room_id uuid not null references public.rooms (id) on delete cascade,
  version integer not null,
  full_state jsonb not null,
  updated_at timestamptz not null default now()
);

create table public.game_public (
  game_id uuid primary key references public.game_states (game_id) on delete cascade,
  room_id uuid not null references public.rooms (id) on delete cascade,
  version integer not null,
  public_state jsonb not null,
  updated_at timestamptz not null default now()
);

create table public.game_private (
  game_id uuid not null references public.game_states (game_id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  hand jsonb not null,
  secret jsonb not null default '{}'::jsonb,
  primary key (game_id, user_id)
);

-- Dev sessions for local Supabase only. Locked from the client API.
-- Leave ALLOW_DEV_AUTH=false on the deployed Lambda.
create table public.dev_tokens (
  token text primary key,
  user_id uuid not null references public.profiles (id) on delete cascade,
  created_at timestamptz not null default now()
);

create index room_players_user_idx on public.room_players (user_id);
create index rooms_code_idx on public.rooms (code);
create index game_public_room_idx on public.game_public (room_id);
create index game_private_user_idx on public.game_private (user_id);
create index game_states_room_idx on public.game_states (room_id);

create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.profiles (id, display_name)
  values (
    new.id,
    left(coalesce(nullif(trim(new.raw_user_meta_data ->> 'display_name'), ''), 'Player'), 20)
  )
  on conflict (id) do nothing;
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

create or replace function public.is_room_member(rid uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.room_players
    where room_id = rid and user_id = auth.uid()
  );
$$;

create or replace function public.save_room_bundle(p_bundle jsonb, p_expected_version integer)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  v_room_id uuid := (p_bundle ->> 'id')::uuid;
  v_version integer := (p_bundle ->> 'version')::int;
  v_game jsonb := p_bundle -> 'game';
  v_game_id uuid;
  v_seat jsonb;
  v_priv jsonb;
begin
  if (p_bundle ->> 'status') not in ('lobby', 'playing', 'finished') then
    raise exception 'invalid room status';
  end if;
  if jsonb_typeof(p_bundle -> 'seats') is distinct from 'array' then
    raise exception 'seats are required';
  end if;

  if p_expected_version = 0 then
    insert into public.rooms (id, code, host_id, status, version)
    values (
      v_room_id,
      p_bundle ->> 'code',
      (p_bundle ->> 'hostId')::uuid,
      p_bundle ->> 'status',
      v_version
    );
  else
    update public.rooms
      set host_id = (p_bundle ->> 'hostId')::uuid,
          status = p_bundle ->> 'status',
          version = v_version,
          updated_at = now()
      where id = v_room_id and version = p_expected_version;
    if not found then
      return -1;
    end if;
  end if;

  delete from public.room_players rp
  where rp.room_id = v_room_id
    and not exists (
      select 1
      from jsonb_array_elements(p_bundle -> 'seats') seat
      where (seat ->> 'userId')::uuid = rp.user_id
    );

  for v_seat in select * from jsonb_array_elements(p_bundle -> 'seats')
  loop
    insert into public.room_players (room_id, user_id, display_name, seat)
    values (
      v_room_id,
      (v_seat ->> 'userId')::uuid,
      v_seat ->> 'displayName',
      (v_seat ->> 'seat')::int
    )
    on conflict (room_id, user_id) do update
      set display_name = excluded.display_name,
          seat = excluded.seat;
  end loop;

  if v_game is null or jsonb_typeof(v_game) is distinct from 'object' then
    delete from public.game_states where room_id = v_room_id;
    return v_version;
  end if;

  v_game_id := (v_game ->> 'id')::uuid;
  delete from public.game_states where room_id = v_room_id and game_id <> v_game_id;

  insert into public.game_states (game_id, room_id, version, full_state)
  values (v_game_id, v_room_id, (v_game ->> 'version')::int, v_game -> 'full')
  on conflict (game_id) do update
    set version = excluded.version,
        full_state = excluded.full_state,
        updated_at = now();

  insert into public.game_public (game_id, room_id, version, public_state)
  values (v_game_id, v_room_id, (v_game ->> 'version')::int, v_game -> 'public')
  on conflict (game_id) do update
    set version = excluded.version,
        public_state = excluded.public_state,
        room_id = excluded.room_id,
        updated_at = now();

  delete from public.game_private where game_id = v_game_id;
  for v_priv in select * from jsonb_array_elements(v_game -> 'private')
  loop
    insert into public.game_private (game_id, user_id, hand, secret)
    values (
      v_game_id,
      (v_priv ->> 'userId')::uuid,
      v_priv -> 'hand',
      coalesce(v_priv -> 'secret', '{}'::jsonb)
    );
  end loop;

  return v_version;
end;
$$;

revoke all on function public.save_room_bundle(jsonb, integer) from public, anon, authenticated;
grant execute on function public.save_room_bundle(jsonb, integer) to service_role;
revoke all on function public.handle_new_user() from public, anon, authenticated;
grant execute on function public.is_room_member(uuid) to authenticated;

alter table public.profiles enable row level security;
alter table public.rooms enable row level security;
alter table public.room_players enable row level security;
alter table public.game_states enable row level security;
alter table public.game_public enable row level security;
alter table public.game_private enable row level security;
alter table public.dev_tokens enable row level security;

revoke all on public.game_states from anon, authenticated;
revoke all on public.dev_tokens from anon, authenticated;
revoke insert, update, delete on public.profiles from anon, authenticated;
revoke insert, update, delete on public.rooms from anon, authenticated;
revoke insert, update, delete on public.room_players from anon, authenticated;
revoke insert, update, delete on public.game_public from anon, authenticated;
revoke insert, update, delete on public.game_private from anon, authenticated;

grant select on public.profiles to authenticated;
grant select on public.rooms to authenticated;
grant select on public.room_players to authenticated;
grant select on public.game_public to authenticated;
grant select on public.game_private to authenticated;

create policy profiles_read on public.profiles
  for select to authenticated using (true);

create policy rooms_read on public.rooms
  for select to authenticated using (public.is_room_member(id));

create policy room_players_read on public.room_players
  for select to authenticated using (public.is_room_member(room_id));

create policy game_public_read on public.game_public
  for select to authenticated using (public.is_room_member(room_id));

create policy game_private_read_own on public.game_private
  for select to authenticated using (user_id = auth.uid());

alter table public.rooms replica identity full;
alter table public.room_players replica identity full;
alter table public.game_public replica identity full;
alter table public.game_private replica identity full;

do $$
begin
  if not exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    create publication supabase_realtime;
  end if;
end $$;

do $$
declare
  tbl text;
begin
  foreach tbl in array array['rooms', 'room_players', 'game_public', 'game_private']
  loop
    if not exists (
      select 1 from pg_publication_tables
      where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = tbl
    ) then
      execute format('alter publication supabase_realtime add table public.%I', tbl);
    end if;
  end loop;
end $$;
