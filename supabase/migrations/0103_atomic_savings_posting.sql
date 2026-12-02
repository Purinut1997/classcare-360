-- Expand only: old clients remain readable; new writes use one atomic RPC.
create table if not exists public.savings_post_requests (
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  request_id uuid not null,
  actor_profile_id uuid not null references public.profiles(id),
  payload jsonb not null,
  response jsonb,
  created_at timestamptz not null default now(),
  primary key (workspace_id, request_id)
);
alter table public.savings_post_requests enable row level security;
create policy savings_post_requests_read_own on public.savings_post_requests
  for select to authenticated using (actor_profile_id = auth.uid() and public.has_workspace_capability(workspace_id, 'savings.write'));
revoke all on public.savings_post_requests from anon, authenticated;
grant select on public.savings_post_requests to authenticated;

create or replace function public.post_savings_entries(
  target_workspace_id uuid, request_id uuid, entries jsonb
) returns jsonb language plpgsql security definer set search_path = public as $$
<<posting>>
declare
  req public.savings_post_requests%rowtype;
  item jsonb;
  account public.savings_accounts%rowtype;
  tx public.savings_transactions%rowtype;
  sid uuid;
  amount numeric;
  next_balance numeric;
  old_opening numeric;
  tx_type text;
  tx_date date;
  accounts_out jsonb := '[]';
  transactions_out jsonb := '[]';
  result jsonb;
begin
  if auth.uid() is null or not public.can_use_module(target_workspace_id, 'savings')
    or not public.has_workspace_capability(target_workspace_id, 'savings.write') then
    raise exception 'savings_post_not_allowed';
  end if;
  if request_id is null or jsonb_typeof(entries) is distinct from 'array'
    or jsonb_array_length(entries) not between 1 and 1000 then
    raise exception 'savings_post_invalid_entries';
  end if;
  insert into public.savings_post_requests(workspace_id, request_id, actor_profile_id, payload)
    values(target_workspace_id, request_id, auth.uid(), entries) on conflict do nothing;
  select * into req from public.savings_post_requests r
    where r.workspace_id = target_workspace_id and r.request_id = post_savings_entries.request_id for update;
  if req.actor_profile_id <> auth.uid() or req.payload <> entries then raise exception 'savings_post_request_conflict'; end if;
  if req.response is not null then
    -- A retry acknowledges the old posting, but returns current balances rather than a stale snapshot.
    return req.response || jsonb_build_object('replayed',true,'accounts',(
      select coalesce(jsonb_agg(to_jsonb(a)), '[]'::jsonb) from public.savings_accounts a
      where a.workspace_id = target_workspace_id and a.student_id in (
        select (value->>'student_id')::uuid from jsonb_array_elements(req.payload)
      )
    ));
  end if;

  -- Stable order prevents two batches locking the same accounts in opposite order.
  for item in select value from jsonb_array_elements(entries) order by value->>'student_id' loop
    sid := (item->>'student_id')::uuid;
    amount := (item->>'amount')::numeric;
    tx_type := item->>'transaction_type';
    tx_date := (item->>'transaction_date')::date;
    if amount is null or amount < 0 or amount > 9999999999.99 or amount <> round(amount, 2)
      or tx_date is null or tx_type is null or tx_type not in ('deposit','withdrawal','opening')
      or (tx_type <> 'opening' and amount = 0) then raise exception 'savings_post_invalid_amount'; end if;
    if not exists(select 1 from public.students s where s.id = sid and s.workspace_id = target_workspace_id)
      or not public.can_access_student(target_workspace_id, sid) then raise exception 'savings_post_student_not_allowed'; end if;
    insert into public.savings_accounts(workspace_id, student_id, balance, status)
      values(target_workspace_id, sid, 0, 'active') on conflict(workspace_id, student_id) do nothing;
    select * into account from public.savings_accounts a
      where a.workspace_id = target_workspace_id and a.student_id = sid for update;
    if account.status <> 'active' then raise exception 'savings_post_account_not_active'; end if;
    tx := null;
    if tx_type = 'opening' then
      select * into tx from public.savings_transactions t where t.workspace_id = target_workspace_id
        and t.student_id = sid and (t.transaction_type = 'adjustment' or t.metadata->>'is_opening_balance' = 'true')
        and not (coalesce(t.metadata,'{}') ? 'voided_at') order by t.created_at desc limit 1 for update;
      old_opening := coalesce((account.metadata->>'opening_balance')::numeric, tx.amount, 0);
      next_balance := account.balance - old_opening + amount;
    else
      next_balance := account.balance + case when tx_type = 'withdrawal' then -amount else amount end;
    end if;
    if next_balance < 0 then raise exception 'savings_post_insufficient_balance'; end if;
    update public.savings_accounts a set balance = next_balance,
      metadata = case when tx_type = 'opening' then coalesce(a.metadata,'{}') || jsonb_build_object(
        'opening_balance',amount,'opening_date',tx_date,'source_grade',coalesce(item->>'source_grade','')) else a.metadata end
      where a.workspace_id = target_workspace_id and a.id = account.id returning * into account;
    if tx_type = 'opening' and tx.id is not null then
      if amount = 0 then
        update public.savings_transactions t set metadata = coalesce(t.metadata,'{}') || jsonb_build_object('voided_at',now())
          where t.workspace_id = target_workspace_id and t.id = tx.id returning * into tx;
      else
        update public.savings_transactions t set amount = posting.amount, transaction_date = tx_date,
          metadata = coalesce(t.metadata,'{}') || jsonb_build_object('is_opening_balance',true,'source_grade',item->>'source_grade')
          where t.workspace_id = target_workspace_id and t.id = tx.id returning * into tx;
      end if;
    elsif amount > 0 then
      insert into public.savings_transactions(workspace_id,account_id,student_id,transaction_type,amount,transaction_date,note,recorded_by,metadata)
      values(target_workspace_id,account.id,sid,case when tx_type = 'opening' then 'adjustment' else tx_type end,
        amount,tx_date,nullif(item->>'note',''),auth.uid(),case when tx_type = 'opening' then jsonb_build_object('is_opening_balance',true,'source_grade',item->>'source_grade') else '{}'::jsonb end)
      returning * into tx;
    end if;
    accounts_out := accounts_out || jsonb_build_array(to_jsonb(account));
    if tx.id is not null then transactions_out := transactions_out || jsonb_build_array(to_jsonb(tx)); end if;
  end loop;
  result := jsonb_build_object('accounts',accounts_out,'transactions',transactions_out);
  update public.savings_post_requests r set response = result
    where r.workspace_id = target_workspace_id and r.request_id = post_savings_entries.request_id;
  insert into public.audit_logs(workspace_id,actor_profile_id,action,entity_table,metadata)
    values(target_workspace_id,auth.uid(),'savings.atomic_post','savings_transactions',jsonb_build_object('request_id',request_id,'count',jsonb_array_length(entries)));
  return result;
end; $$;
revoke all on function public.post_savings_entries(uuid,uuid,jsonb) from public, anon;
grant execute on function public.post_savings_entries(uuid,uuid,jsonb) to authenticated;
