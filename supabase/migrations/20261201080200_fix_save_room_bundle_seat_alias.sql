-- `seat` in the stale-player delete bound to room_players.seat (integer), so
-- `seat ->>` raised "operator does not exist: integer ->> unknown" and PostgREST
-- returned 404. Alias the jsonb element as seat_json. Same change as the live
-- migration fix_save_room_bundle_seat_alias on the deployed database.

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
      from jsonb_array_elements(p_bundle -> 'seats') seat_json
      where (seat_json ->> 'userId')::uuid = rp.user_id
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
