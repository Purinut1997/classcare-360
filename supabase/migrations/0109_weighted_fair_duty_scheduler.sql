-- Expand-only migration for Weighted-Fair Duty Scheduler & Student Selection
-- Strictly non-breaking: adds nullable/defaulted workload_weight column and introduces generate_weighted_duty_range v2 RPC.

alter table public.duty_tasks
  add column if not exists workload_weight smallint not null default 1
  check (workload_weight between 1 and 5);

create or replace function public.generate_weighted_duty_range(
  target_workspace_id uuid,
  target_classroom_id uuid,
  target_start_date date,
  target_end_date date,
  target_scope text default 'custom',
  included_student_ids uuid[] default null,
  task_weight_overrides jsonb default '{}'::jsonb
)
returns jsonb
language plpgsql
security invoker
set search_path = public
as $$
declare
  target_date date;
  target_week date;
  week_id uuid;
  task_row record;
  slot_no integer;
  picked uuid;
  generated_count integer := 0;
  school_day_count integer := 0;
  week_count integer := 0;
  eff_weight integer;
  avg_task_weight numeric := 1.0;
begin
  if not (
    public.is_superadmin()
    or (
      public.has_workspace_capability(target_workspace_id, 'duty.manage')
      and public.can_access_workspace_scope(target_workspace_id, target_classroom_id)
    )
  ) then
    raise exception 'not_allowed';
  end if;

  if target_scope not in ('day', 'month', 'term', 'custom') then
    raise exception 'invalid_scope';
  end if;

  if target_start_date is null or target_end_date is null or target_end_date < target_start_date then
    raise exception 'invalid_date_range';
  end if;

  if target_end_date - target_start_date > 200 then
    raise exception 'date_range_too_large';
  end if;

  if not exists (
    select 1
    from public.classrooms
    where id = target_classroom_id
      and workspace_id = target_workspace_id
  ) then
    raise exception 'classroom_not_found';
  end if;

  if included_student_ids is not null and coalesce(array_length(included_student_ids, 1), 0) = 0 then
    raise exception 'no_students_selected';
  end if;

  -- Preserve checked/completed records; replace only pending ('assigned') slots in range
  delete from public.duty_assignments
  where workspace_id = target_workspace_id
    and duty_date between target_start_date and target_end_date
    and status = 'assigned'
    and duty_task_id in (
      select id
      from public.duty_tasks
      where workspace_id = target_workspace_id
        and classroom_id = target_classroom_id
    );

  select coalesce(
    sum(
      greatest(
        1,
        least(
          5,
          coalesce(
            case when (task_weight_overrides ->> dt0.id::text) ~ '^[1-5]$' then (task_weight_overrides ->> dt0.id::text)::integer else null end,
            dt0.workload_weight,
            1
          )
        )
      )::numeric
      * greatest(1, dt0.slots_per_day)::numeric
      * greatest(1, coalesce(array_length(dt0.active_weekdays, 1), 5))::numeric
    )
    / nullif(
      sum(
        greatest(1, dt0.slots_per_day)::numeric
        * greatest(1, coalesce(array_length(dt0.active_weekdays, 1), 5))::numeric
      ),
      0
    ),
    1.0
  )
  into avg_task_weight
  from public.duty_tasks dt0
  where dt0.workspace_id = target_workspace_id
    and dt0.classroom_id = target_classroom_id
    and dt0.is_active
    and dt0.rotation_strategy <> 'manual';

  for target_date in select generate_series(target_start_date, target_end_date, '1 day'::interval)::date loop
    -- Skip holidays and school closures
    if exists (
      select 1
      from public.school_calendar_days
      where workspace_id = target_workspace_id
        and calendar_date = target_date
        and day_type in ('holiday', 'closed')
    ) then
      continue;
    end if;

    if not exists (
      select 1
      from public.duty_tasks
      where workspace_id = target_workspace_id
        and classroom_id = target_classroom_id
        and is_active
        and rotation_strategy <> 'manual'
        and extract(isodow from target_date)::integer = any(active_weekdays)
    ) then
      continue;
    end if;

    target_week := target_date - (extract(isodow from target_date)::integer - 1);

    insert into public.duty_weeks (
      workspace_id,
      classroom_id,
      week_start,
      strategy,
      status,
      generated_by,
      published_at,
      metadata
    )
    values (
      target_workspace_id,
      target_classroom_id,
      target_week,
      'balanced',
      'published',
      auth.uid(),
      now(),
      jsonb_build_object(
        'generation_scope', target_scope,
        'range_start', target_start_date,
        'range_end', target_end_date,
        'scheduler_version', 'weighted_fair_v2'
      )
    )
    on conflict (workspace_id, classroom_id, week_start) do update
      set strategy = 'balanced',
          status = 'published',
          generated_by = auth.uid(),
          published_at = now(),
          updated_at = now(),
          metadata = public.duty_weeks.metadata || excluded.metadata
    returning id into week_id;

    school_day_count := school_day_count + 1;

    -- Assign heaviest tasks first (Longest Processing Time / LPT weighted-fair order)
    for task_row in
      select
        dt.*,
        greatest(
          1,
          least(
            5,
            coalesce(
              case when (task_weight_overrides ->> dt.id::text) ~ '^[1-5]$' then (task_weight_overrides ->> dt.id::text)::integer else null end,
              dt.workload_weight,
              1
            )
          )
        ) as effective_weight
      from public.duty_tasks dt
      where dt.workspace_id = target_workspace_id
        and dt.classroom_id = target_classroom_id
        and dt.is_active
        and dt.rotation_strategy <> 'manual'
        and extract(isodow from target_date)::integer = any(dt.active_weekdays)
      order by effective_weight desc, dt.sort_order asc, dt.name asc
    loop
      eff_weight := task_row.effective_weight;

      for slot_no in 1..task_row.slots_per_day loop
        -- Preserve checked slots
        if exists (
          select 1
          from public.duty_assignments existing_assignment
          where existing_assignment.duty_week_id = week_id
            and existing_assignment.duty_task_id = task_row.id
            and existing_assignment.duty_date = target_date
            and existing_assignment.slot_number = slot_no
        ) then
          continue;
        end if;

        picked := null;

        if task_row.rotation_strategy = 'fixed' then
          select da.student_id
          into picked
          from public.duty_assignments da
          join public.students s
            on s.id = da.student_id
           and s.workspace_id = target_workspace_id
           and s.status = 'active'
           and s.classroom_id = target_classroom_id
          where da.workspace_id = target_workspace_id
            and da.duty_task_id = task_row.id
            and da.duty_date = target_date - 7
            and da.slot_number = slot_no
            and (included_student_ids is null or s.id = any(included_student_ids))
            and not exists (
              select 1
              from public.duty_assignments current_da
              where current_da.workspace_id = target_workspace_id
                and current_da.duty_date = target_date
                and current_da.student_id = da.student_id
            )
          limit 1;
        end if;

        if picked is null then
          select s.id
          into picked
          from public.students s
          cross join lateral (
            select
              coalesce((
                select count(*)
                from public.duty_assignments h
                where h.workspace_id = target_workspace_id
                  and h.student_id = s.id
                  and h.duty_date between target_start_date and target_end_date
                  and h.status <> 'excused'
              ), 0) as range_count,
              coalesce((
                select sum(
                  greatest(
                    1,
                    least(
                      5,
                      coalesce(
                        case when (task_weight_overrides ->> dt2.id::text) ~ '^[1-5]$' then (task_weight_overrides ->> dt2.id::text)::integer else null end,
                        dt2.workload_weight,
                        1
                      )
                    )
                  )
                )
                from public.duty_assignments h
                join public.duty_tasks dt2 on dt2.id = h.duty_task_id
                where h.workspace_id = target_workspace_id
                  and h.student_id = s.id
                  and h.duty_date between target_start_date and target_end_date
                  and h.status <> 'excused'
              ), 0) as range_weight,
              coalesce((
                select count(*)
                from public.duty_assignments h
                where h.workspace_id = target_workspace_id
                  and h.student_id = s.id
                  and h.duty_task_id = task_row.id
                  and h.duty_date between target_start_date and target_end_date
                  and h.status <> 'excused'
              ), 0) as same_task_count,
              coalesce((
                select count(*)
                from public.duty_assignments h
                join public.duty_tasks dt3 on dt3.id = h.duty_task_id
                where h.workspace_id = target_workspace_id
                  and h.student_id = s.id
                  and h.duty_date between target_start_date and target_end_date
                  and h.status <> 'excused'
                  and greatest(
                    1,
                    least(
                      5,
                      coalesce(
                        case when (task_weight_overrides ->> dt3.id::text) ~ '^[1-5]$' then (task_weight_overrides ->> dt3.id::text)::integer else null end,
                        dt3.workload_weight,
                        1
                      )
                    )
                  ) >= 3
              ), 0) as heavy_count,
              case
                when eff_weight >= 3 and exists (
                  select 1
                  from public.duty_assignments c
                  where c.workspace_id = target_workspace_id
                    and c.student_id = s.id
                    and c.duty_task_id = task_row.id
                    and c.duty_date between target_date - 2 and target_date - 1
                ) then 1
                else 0
              end as heavy_recent_guard,
              case
                when exists (
                  select 1
                  from public.duty_assignments c
                  where c.workspace_id = target_workspace_id
                    and c.student_id = s.id
                    and c.duty_task_id = task_row.id
                    and c.duty_date between target_date - 3 and target_date - 1
                ) then 2
                when exists (
                  select 1
                  from public.duty_assignments c
                  where c.workspace_id = target_workspace_id
                    and c.student_id = s.id
                    and c.duty_date = target_date - 1
                ) then 1
                else 0
              end as cooldown_penalty,
              coalesce((
                select sum(
                  greatest(
                    1,
                    least(
                      5,
                      coalesce(
                        case when (task_weight_overrides ->> dt4.id::text) ~ '^[1-5]$' then (task_weight_overrides ->> dt4.id::text)::integer else null end,
                        dt4.workload_weight,
                        1
                      )
                    )
                  )
                )
                from public.duty_assignments p
                join public.duty_tasks dt4 on dt4.id = p.duty_task_id
                where p.workspace_id = target_workspace_id
                  and p.student_id = s.id
                  and p.duty_date between target_start_date - 30 and target_start_date - 1
                  and p.status <> 'excused'
              ), 0) as prior_weight,
              case
                when exists (
                  select 1
                  from public.duty_assignments da
                  where da.workspace_id = target_workspace_id
                    and da.duty_date = target_date
                    and da.student_id = s.id
                ) then 1
                else 0
              end as assigned_today
          ) metrics
          where s.workspace_id = target_workspace_id
            and s.classroom_id = target_classroom_id
            and s.status = 'active'
            and (included_student_ids is null or s.id = any(included_student_ids))
          order by
            metrics.assigned_today asc,
            case when task_row.rotation_strategy = 'random' then random() else 0 end,
            metrics.range_count asc,
            metrics.heavy_recent_guard asc,
            case when eff_weight >= 3 then metrics.heavy_count else 0 end asc,
            metrics.same_task_count asc,
            abs((metrics.range_weight + eff_weight)::numeric - (metrics.range_count + 1)::numeric * avg_task_weight) asc,
            metrics.cooldown_penalty asc,
            metrics.prior_weight asc,
            s.student_code asc,
            s.id asc
          limit 1;
        end if;

        if picked is not null then
          insert into public.duty_assignments (
            workspace_id,
            duty_week_id,
            duty_task_id,
            duty_date,
            student_id,
            slot_number
          )
          values (
            target_workspace_id,
            week_id,
            task_row.id,
            target_date,
            picked,
            slot_no
          );
          generated_count := generated_count + 1;
        end if;
      end loop;
    end loop;
  end loop;

  select count(distinct week_start)
  into week_count
  from public.duty_weeks
  where workspace_id = target_workspace_id
    and classroom_id = target_classroom_id
    and week_start between target_start_date - 6 and target_end_date;

  return jsonb_build_object(
    'scope', target_scope,
    'start_date', target_start_date,
    'end_date', target_end_date,
    'school_days', school_day_count,
    'weeks', week_count,
    'assignments', generated_count
  );
end $$;

revoke all on function public.generate_weighted_duty_range(uuid, uuid, date, date, text, uuid[], jsonb) from public;
grant execute on function public.generate_weighted_duty_range(uuid, uuid, date, date, text, uuid[], jsonb) to authenticated;

notify pgrst, 'reload schema';
