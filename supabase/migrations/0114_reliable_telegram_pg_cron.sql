-- 0114_reliable_telegram_pg_cron.sql
-- Move scheduled Telegram notifications & early warning evaluation from best-effort
-- GitHub Actions cron to Supabase pg_cron + pg_net authenticated via Vault + HMAC-SHA256.

create extension if not exists pgcrypto;
create extension if not exists pg_cron;
create extension if not exists pg_net;

create schema if not exists private;
revoke all on schema private from public, anon, authenticated;

create or replace function private.upsert_cron_vault_secret(
  p_name text,
  p_value text,
  p_description text default ''
)
returns void
language plpgsql
security definer
set search_path = vault, public, pg_catalog
as $$
declare
  v_secret_id uuid;
begin
  if p_name is null or length(trim(p_name)) = 0 then
    raise exception 'Vault secret name is required';
  end if;
  if p_value is null or length(trim(p_value)) = 0 then
    raise exception 'Vault secret value is required for %', p_name;
  end if;

  select id
    into v_secret_id
    from vault.secrets
   where name = trim(p_name)
   limit 1;

  if v_secret_id is null then
    perform vault.create_secret(trim(p_value), trim(p_name), coalesce(p_description, ''));
  else
    perform vault.update_secret(v_secret_id, trim(p_value), trim(p_name), coalesce(p_description, ''));
  end if;
end;
$$;

revoke all on function private.upsert_cron_vault_secret(text, text, text) from public, anon, authenticated;

create or replace function private.invoke_scheduled_automation_cron(
  p_job text default 'tick'
)
returns bigint
language plpgsql
security definer
set search_path = public, extensions, pg_catalog
as $$
declare
  v_url text;
  v_hmac_key text;
  v_ts text;
  v_sig text;
  v_request_id bigint;
begin
  select decrypted_secret
    into v_url
    from vault.decrypted_secrets
   where name = 'cc360_supabase_url'
   limit 1;

  select decrypted_secret
    into v_hmac_key
    from vault.decrypted_secrets
   where name = 'cc360_automation_hmac_key'
   limit 1;

  if v_url is null or length(trim(v_url)) = 0 or v_hmac_key is null or length(trim(v_hmac_key)) = 0 then
    return null;
  end if;

  v_ts := floor(extract(epoch from clock_timestamp()))::bigint::text;
  v_sig := encode(
    hmac(
      convert_to('cc360-automation-cron:' || v_ts, 'utf8'),
      convert_to(trim(v_hmac_key), 'utf8'),
      'sha256'
    ),
    'hex'
  );

  select net.http_post(
    url := trim(trailing '/' from trim(v_url)) || '/functions/v1/scheduled-automation-cron',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'x-cron-ts', v_ts,
      'x-cron-sig', v_sig
    ),
    body := jsonb_build_object(
      'job', coalesce(nullif(trim(p_job), ''), 'tick')
    ),
    timeout_milliseconds := 15000
  ) into v_request_id;

  return v_request_id;
end;
$$;

revoke all on function private.invoke_scheduled_automation_cron(text) from public, anon, authenticated;

do $$
declare
  v_job record;
begin
  for v_job in
    select jobid
      from cron.job
     where jobname in (
       'cc360-telegram-tick-early',
       'cc360-telegram-tick-day',
       'cc360-early-warning-morning',
       'cc360-early-warning-evening'
     )
  loop
    perform cron.unschedule(v_job.jobid);
  end loop;
end;
$$;

-- 05:00–06:55 Asia/Bangkok (22:00–23:55 UTC previous day)
select cron.schedule(
  'cc360-telegram-tick-early',
  '*/5 22-23 * * *',
  $$select private.invoke_scheduled_automation_cron('tick');$$
);

-- 07:00–21:55 Asia/Bangkok (00:00–14:55 UTC)
select cron.schedule(
  'cc360-telegram-tick-day',
  '*/5 0-14 * * *',
  $$select private.invoke_scheduled_automation_cron('tick');$$
);

-- Early warning evaluation at 06:00 Asia/Bangkok (23:00 UTC previous day)
select cron.schedule(
  'cc360-early-warning-morning',
  '0 23 * * *',
  $$select private.invoke_scheduled_automation_cron('early_warning');$$
);

-- Early warning evaluation at 16:30 Asia/Bangkok (09:30 UTC)
select cron.schedule(
  'cc360-early-warning-evening',
  '30 9 * * *',
  $$select private.invoke_scheduled_automation_cron('early_warning');$$
);
