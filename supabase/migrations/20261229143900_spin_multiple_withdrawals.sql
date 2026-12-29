-- Allow only admin-selected Spin players to submit another withdrawal while
-- previous requests are still pending or paying. Everyone else keeps the
-- original one-pending-withdrawal rule.
alter table public.spin_players
  add column if not exists allow_multiple_withdrawals boolean not null default false;

create or replace function public.spin_request_withdrawal(
  _tg bigint, _coins numeric, _ton numeric, _wallet text, _display_name text
) returns bigint
language plpgsql
security definer
set search_path = public
as $$
declare
  _u text;
  _f text;
  _allowed boolean := false;
  _multi boolean := false;
  _proof text;
  _id bigint;
begin
  if coalesce(_coins, 0) <= 0 or coalesce(_ton, 0) <= 0 then
    raise exception 'Enter a valid amount';
  end if;

  select coalesce(allow_withdrawal_name_change, false),
         coalesce(allow_multiple_withdrawals, false)
    into _allowed, _multi
    from public.spin_players
   where tg_id = _tg;
  if not found then
    raise exception 'Player not found';
  end if;

  if not _multi and exists (
    select 1 from public.spin_withdrawals
     where tg_id = _tg and status in ('pending', 'paying')
  ) then
    raise exception 'You already have a withdrawal waiting for approval.';
  end if;

  if _allowed then
    _proof := nullif(left(trim(coalesce(_display_name, '')), 60), '');
  else
    _proof := null;
  end if;

  update public.spin_players
     set coins = coins - _coins,
         total_withdrawn = total_withdrawn + _coins,
         version = version + 1,
         updated_at = now()
   where tg_id = _tg and coins >= _coins
  returning username, first_name into _u, _f;
  if not found then
    raise exception 'You don''t have enough coins for this withdrawal.';
  end if;

  insert into public.spin_withdrawals (tg_id, username, first_name, coins, ton, wallet, proof_name)
  values (_tg, coalesce(_u, ''), coalesce(_f, ''), _coins, _ton, left(trim(_wallet), 100), _proof)
  returning id into _id;
  return _id;
end;
$$;

revoke all on function public.spin_request_withdrawal(bigint, numeric, numeric, text, text) from public, anon, authenticated;
grant execute on function public.spin_request_withdrawal(bigint, numeric, numeric, text, text) to service_role;
