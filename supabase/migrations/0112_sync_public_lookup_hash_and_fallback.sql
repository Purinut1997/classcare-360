-- =============================================================================
-- Migration 0112: Auto-sync student public_lookup_id_hash + Backfill + Lookup Fallback
-- =============================================================================
-- Fixes /public/report returning student_not_found for DMC-imported students whose
-- 13-digit Thai ID lives in metadata->>'dmc_id_card' / 'citizen_id' / 'national_id'
-- without having public_lookup_id_hash precomputed.
-- =============================================================================

-- 1. Trigger function to keep metadata.public_lookup_id_hash & public_lookup_last4 synced
create or replace function public.sync_student_public_lookup_hash()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  raw_cid text;
  normalized_cid text;
  computed_hash text;
begin
  raw_cid := coalesce(
    nullif(new.metadata->>'dmc_id_card', ''),
    nullif(new.metadata->>'citizen_id', ''),
    nullif(new.metadata->>'national_id', ''),
    ''
  );
  normalized_cid := public.normalize_thai_citizen_id(raw_cid);

  if pg_catalog.length(normalized_cid) = 13
     and new.birth_date is not null
     and new.workspace_id is not null then
    computed_hash := public.public_lookup_hash(new.workspace_id, new.birth_date, normalized_cid);
    new.metadata := pg_catalog.jsonb_set(
      pg_catalog.jsonb_set(
        coalesce(new.metadata, '{}'::jsonb),
        '{public_lookup_id_hash}',
        pg_catalog.to_jsonb(computed_hash),
        true
      ),
      '{public_lookup_last4}',
      pg_catalog.to_jsonb(pg_catalog."right"(normalized_cid, 4)),
      true
    );
  end if;

  return new;
end;
$$;

revoke execute on function public.sync_student_public_lookup_hash() from public, anon, authenticated;

drop trigger if exists trg_students_sync_public_lookup_hash on public.students;
create trigger trg_students_sync_public_lookup_hash
before insert or update of birth_date, metadata
on public.students
for each row
execute function public.sync_student_public_lookup_hash();

-- 2. Backfill all existing students that already have birth_date + 13-digit Thai ID
update public.students s
set metadata = jsonb_set(
      jsonb_set(
        coalesce(s.metadata, '{}'::jsonb),
        '{public_lookup_id_hash}',
        to_jsonb(
          public.public_lookup_hash(
            s.workspace_id,
            s.birth_date,
            public.normalize_thai_citizen_id(
              coalesce(
                nullif(s.metadata->>'dmc_id_card', ''),
                nullif(s.metadata->>'citizen_id', ''),
                nullif(s.metadata->>'national_id', ''),
                ''
              )
            )
          )
        ),
        true
      ),
      '{public_lookup_last4}',
      to_jsonb(
        right(
          public.normalize_thai_citizen_id(
            coalesce(
              nullif(s.metadata->>'dmc_id_card', ''),
              nullif(s.metadata->>'citizen_id', ''),
              nullif(s.metadata->>'national_id', ''),
              ''
            )
          ),
          4
        )
      ),
      true
    )
where s.birth_date is not null
  and length(
    public.normalize_thai_citizen_id(
      coalesce(
        nullif(s.metadata->>'dmc_id_card', ''),
        nullif(s.metadata->>'citizen_id', ''),
        nullif(s.metadata->>'national_id', ''),
        ''
      )
    )
  ) = 13
  and (
    s.metadata->>'public_lookup_id_hash' is distinct from public.public_lookup_hash(
      s.workspace_id,
      s.birth_date,
      public.normalize_thai_citizen_id(
        coalesce(
          nullif(s.metadata->>'dmc_id_card', ''),
          nullif(s.metadata->>'citizen_id', ''),
          nullif(s.metadata->>'national_id', ''),
          ''
        )
      )
    )
    or nullif(s.metadata->>'public_lookup_last4', '') is null
  );

-- 3. Enhance lookup_public_student_report with direct normalized metadata fallback (preserves 0100 signature & rate limits)
create or replace function public.lookup_public_student_report(
  target_workspace_id uuid,
  citizen_id text,
  target_birth_date date
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  workspace_record record;
  student_record record;
  attempt_record public.public_report_lookup_attempts%rowtype;
  policy jsonb;
  normalized_id text := public.normalize_thai_citizen_id(citizen_id);
  cid_attempt_hash text;
  lookup_hash text;
  next_failed_count integer;
  attendance_payload jsonb := 'null'::jsonb;
  scores_payload jsonb := 'null'::jsonb;
  savings_payload jsonb := 'null'::jsonb;
  behavior_payload jsonb := 'null'::jsonb;
  home_visit_payload jsonb := 'null'::jsonb;
  guardians_payload jsonb := 'null'::jsonb;
begin
  if length(normalized_id) <> 13 or target_birth_date is null then
    return jsonb_build_object('ok', false, 'reason', 'invalid_identity');
  end if;

  select id, name, school_name, academic_year, settings
    into workspace_record
  from public.workspaces
  where id = target_workspace_id
    and archived_at is null;

  if workspace_record.id is null then
    return jsonb_build_object('ok', false, 'reason', 'workspace_not_found');
  end if;

  policy := coalesce(workspace_record.settings->'public_report', '{}'::jsonb);

  if not coalesce((policy->>'enabled')::boolean, false) then
    return jsonb_build_object('ok', false, 'reason', 'public_report_disabled');
  end if;

  cid_attempt_hash := encode(
    extensions.digest(target_workspace_id::text || ':public_report_cid:' || normalized_id, 'sha256'),
    'hex'
  );

  select *
    into attempt_record
  from public.public_report_lookup_attempts
  where workspace_id = target_workspace_id
    and citizen_id_hash = cid_attempt_hash;

  if attempt_record.locked_until is not null and attempt_record.locked_until > now() then
    return jsonb_build_object('ok', false, 'reason', 'rate_limited');
  end if;

  lookup_hash := public.public_lookup_hash(target_workspace_id, target_birth_date, normalized_id);

  select s.id,
         s.student_code,
         s.first_name,
         s.last_name,
         s.nickname,
         s.status,
         s.birth_date,
         c.name as classroom_name
    into student_record
  from public.students s
  left join public.classrooms c on c.id = s.classroom_id
  where s.workspace_id = target_workspace_id
    and s.birth_date = target_birth_date
    and s.status in ('active', 'transferred', 'graduated')
    and (
      s.metadata->>'public_lookup_id_hash' = lookup_hash
      or public.normalize_thai_citizen_id(
        coalesce(
          nullif(s.metadata->>'dmc_id_card', ''),
          nullif(s.metadata->>'citizen_id', ''),
          nullif(s.metadata->>'national_id', ''),
          ''
        )
      ) = normalized_id
    )
  limit 1;

  if student_record.id is null then
    next_failed_count := case
      when attempt_record.citizen_id_hash is null or attempt_record.window_started_at < (now() - interval '15 minutes')
        then 1
      else attempt_record.failed_count + 1
    end;

    insert into public.public_report_lookup_attempts (
      workspace_id,
      citizen_id_hash,
      failed_count,
      window_started_at,
      locked_until,
      updated_at
    )
    values (
      target_workspace_id,
      cid_attempt_hash,
      next_failed_count,
      case
        when attempt_record.citizen_id_hash is null or attempt_record.window_started_at < (now() - interval '15 minutes')
          then now()
        else attempt_record.window_started_at
      end,
      case when next_failed_count >= 5 then now() + interval '15 minutes' else null end,
      now()
    )
    on conflict (workspace_id, citizen_id_hash) do update
    set failed_count = excluded.failed_count,
        window_started_at = excluded.window_started_at,
        locked_until = excluded.locked_until,
        updated_at = now();

    if next_failed_count >= 5 then
      return jsonb_build_object('ok', false, 'reason', 'rate_limited');
    end if;

    return jsonb_build_object('ok', false, 'reason', 'student_not_found');
  end if;

  -- Reset failed attempt counter on valid lookup
  if attempt_record.citizen_id_hash is not null then
    delete from public.public_report_lookup_attempts
    where workspace_id = target_workspace_id
      and citizen_id_hash = cid_attempt_hash;
  end if;

  if coalesce((policy->>'attendance')::boolean, false) then
    select jsonb_build_object(
      'total', count(*),
      'present', count(*) filter (where ar.status = 'present'),
      'absent', count(*) filter (where ar.status = 'absent'),
      'late', count(*) filter (where ar.status = 'late'),
      'leave', count(*) filter (where ar.status = 'leave'),
      'latest', '[]'::jsonb
    )
      into attendance_payload
    from public.attendance_records ar
    join public.attendance_sessions ats on ats.id = ar.session_id
    where ar.workspace_id = target_workspace_id
      and ar.student_id = student_record.id;
  end if;

  if coalesce((policy->>'scores')::boolean, false) then
    select jsonb_build_object(
      'entries', count(se.*),
      'average_percent', round(avg((se.score / nullif(sa.max_score, 0)) * 100), 2),
      'latest', '[]'::jsonb
    )
      into scores_payload
    from public.score_entries se
    join public.score_assessments sa on sa.id = se.assessment_id
    where se.workspace_id = target_workspace_id
      and se.student_id = student_record.id;
  end if;

  if coalesce((policy->>'savings')::boolean, false) then
    select jsonb_build_object(
      'balance', coalesce(sa.balance, 0),
      'status', sa.status
    )
      into savings_payload
    from public.savings_accounts sa
    where sa.workspace_id = target_workspace_id
      and sa.student_id = student_record.id;
  end if;

  if coalesce((policy->>'behavior')::boolean, false) then
    select jsonb_build_object(
      'records', count(*),
      'positive', count(*) filter (where tone = 'positive'),
      'concern', count(*) filter (where tone = 'concern'),
      'follow_up', count(*) filter (where follow_up_status <> 'none')
    )
      into behavior_payload
    from public.behavior_records
    where workspace_id = target_workspace_id
      and student_id = student_record.id;
  end if;

  if coalesce((policy->>'home_visit')::boolean, false) then
    select jsonb_build_object(
      'status', status,
      'completion_percent', completion_percent,
      'updated_at', updated_at
    )
      into home_visit_payload
    from public.student_home_visits
    where workspace_id = target_workspace_id
      and student_id = student_record.id
    order by updated_at desc
    limit 1;
  end if;

  if coalesce((policy->>'guardians')::boolean, false) then
    select coalesce(jsonb_agg(jsonb_build_object(
      'relation', relation,
      'display_name', display_name,
      'is_primary', is_primary
    ) order by is_primary desc, created_at asc), '[]'::jsonb)
      into guardians_payload
    from public.student_guardians
    where workspace_id = target_workspace_id
      and student_id = student_record.id
      and consent_status = 'granted';
  end if;

  return jsonb_build_object(
    'ok', true,
    'workspace', jsonb_build_object(
      'id', workspace_record.id,
      'name', workspace_record.name,
      'school_name', workspace_record.school_name,
      'academic_year', workspace_record.academic_year
    ),
    'student', jsonb_build_object(
      'student_code', student_record.student_code,
      'first_name', student_record.first_name,
      'last_name', student_record.last_name,
      'nickname', student_record.nickname,
      'classroom_name', student_record.classroom_name,
      'status', student_record.status
    ),
    'policy', policy,
    'attendance', attendance_payload,
    'scores', scores_payload,
    'savings', savings_payload,
    'behavior', behavior_payload,
    'home_visit', home_visit_payload,
    'guardians', guardians_payload
  );
end;
$$;

revoke all on function public.lookup_public_student_report(uuid, text, date) from public;
grant execute on function public.lookup_public_student_report(uuid, text, date) to authenticated, anon;

notify pgrst, 'reload schema';
