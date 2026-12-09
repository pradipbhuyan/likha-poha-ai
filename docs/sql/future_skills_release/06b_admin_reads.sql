-- Stage 06b: privacy-limited Admin review, analytics and audit read models.
-- DO NOT EXECUTE: incomplete proposal; analytics contract and full package remain unresolved.
begin;
set local lock_timeout = '2s';
set local statement_timeout = '30s';

create function public.fsc_work_review_search(
  p_reviewer_id uuid, p_status text, p_track text, p_challenge_key text,
  p_student_id uuid, p_limit integer, p_offset integer,
  p_grade integer default null, p_submitted_from date default null, p_submitted_to date default null
) returns jsonb language plpgsql security definer set search_path = pg_catalog as $$
declare v_items jsonb; v_total bigint;
begin
  if not exists (select 1 from public.profiles where id = p_reviewer_id and role::text = 'admin') then
    raise exception using errcode = '42501', message = 'FSC_DENIED';
  end if;
  if p_status is null or p_status not in ('pending','reviewed','all')
     or (p_track is not null and p_track not in ('tech_ai','creativity','communication','enterprise','analysis','collaboration'))
     or (p_challenge_key is not null and (length(btrim(p_challenge_key)) < 1 or length(p_challenge_key) > 64))
     or p_limit is null or p_limit not between 1 and 100
     or p_offset is null or p_offset < 0
     or (p_grade is not null and p_grade not between 5 and 12)
     or (p_submitted_from is not null and p_submitted_to is not null
         and p_submitted_from > p_submitted_to) then
    raise exception using errcode = '22023', message = 'FSC_INVALID';
  end if;
  with filtered as (
    select s.id, s.student_id, s.response_snapshot, s.submitted_at,
           case when r.id is null then 'pending' else 'reviewed' end as review_status
    from public.future_skills_submissions s
    left join public.future_skills_reviews r on r.submission_id = s.id
    where (p_status = 'all' or p_status = case when r.id is null then 'pending' else 'reviewed' end)
      and (p_student_id is null or s.student_id = p_student_id)
      and (p_track is null or s.challenge_snapshot->>'track' = p_track)
      and (p_challenge_key is null or s.challenge_snapshot->>'id' = p_challenge_key)
      and (p_grade is null or s.submission_grade = p_grade)
      and (p_submitted_from is null or s.submitted_at >= (p_submitted_from::timestamp at time zone 'UTC'))
      and (p_submitted_to is null or s.submitted_at < ((p_submitted_to + 1)::timestamp at time zone 'UTC'))
  ), page as (
    select * from filtered order by submitted_at desc, id desc limit p_limit offset p_offset
  )
  select coalesce(jsonb_agg(jsonb_build_object(
           'student_id', student_id, 'status', review_status,
           'submission', response_snapshot
         ) order by submitted_at desc, id desc), '[]'::jsonb),
         (select count(*) from filtered)
    into v_items, v_total from page;
  return jsonb_build_object('items', v_items, 'total', v_total);
end;
$$;
revoke all on function public.fsc_work_review_search(uuid,text,text,text,uuid,integer,integer,integer,date,date)
  from public, anon, authenticated;
grant execute on function public.fsc_work_review_search(uuid,text,text,text,uuid,integer,integer,integer,date,date)
  to service_role;

create function public.fsc_work_review_detail(p_reviewer_id uuid, p_submission_id uuid)
returns jsonb language plpgsql security definer set search_path = pg_catalog as $$
declare v_result jsonb;
begin
  if not exists (select 1 from public.profiles where id = p_reviewer_id and role::text = 'admin') then
    raise exception using errcode = '42501', message = 'FSC_DENIED';
  end if;
  select jsonb_build_object(
    'student_id', s.student_id,
    'status', case when r.id is null then 'pending' else 'reviewed' end,
    'submission', s.response_snapshot,
    'history', coalesce((select jsonb_agg(jsonb_build_object(
      'id', h.id, 'criteria', h.criteria, 'feedback', h.feedback,
      'reviewed_at', h.reviewed_at
    ) order by h.reviewed_at, h.id) from public.future_skills_reviews h
      where h.submission_id = s.id), '[]'::jsonb)
  ) into v_result
  from public.future_skills_submissions s
  left join public.future_skills_reviews r on r.submission_id = s.id
  where s.id = p_submission_id;
  if v_result is null then
    raise exception using errcode = 'P0002', message = 'FSC_NOT_FOUND';
  end if;
  return v_result;
end;
$$;
revoke all on function public.fsc_work_review_detail(uuid,uuid) from public, anon, authenticated;
grant execute on function public.fsc_work_review_detail(uuid,uuid) to service_role;

-- Internal aggregate: current profile grade is the only grade available for
-- workspace starts. Historical submission-grade snapshots are not substituted.
-- Event counts are independent; conversion rates use intersecting cohorts.
create function public.fsc_analytics_interval(p_start timestamptz, p_end timestamptz, p_grade integer)
returns jsonb language sql stable set search_path = pg_catalog as $$
  with eligible as (
    select p.id from public.profiles p
    where p.role::text in ('student','child')
      and case
        when btrim(p.grade::text) ~* '^(Grade[[:space:]]*)?([5-9]|1[0-2])$'
        then p_grade is null
          or regexp_replace(btrim(p.grade::text), '^Grade[[:space:]]*', '', 'i')::integer = p_grade
        else false
      end
  ), assessed as (
    select distinct a.student_id from public.future_skills_assessments a
    join eligible e on e.id = a.student_id
    where a.status = 'completed' and a.completed_at >= p_start and a.completed_at < p_end
  ), started as (
    select w.id, w.student_id from public.future_skills_workspaces w
    where w.created_at >= p_start and w.created_at < p_end
      and (p_grade is null or exists (select 1 from eligible e where e.id = w.student_id))
  ), submitted as (
    select s.id, s.student_id, s.workspace_id from public.future_skills_submissions s
    where s.submitted_at >= p_start and s.submitted_at < p_end
      and (p_grade is null or exists (select 1 from eligible e where e.id = s.student_id))
  ), reviewed as (
    select s.id, s.student_id from public.future_skills_reviews r
    join public.future_skills_submissions s on s.id = r.submission_id
    where r.reviewed_at >= p_start and r.reviewed_at < p_end
      and (p_grade is null or exists (select 1 from eligible e where e.id = s.student_id))
  ), totals as (
    select
      (select count(*) from eligible) as eligible,
      (select count(*) from assessed) as assessed,
      (select count(distinct student_id) from started) as starters,
      (select count(distinct student_id) from submitted) as submitters,
      (select count(distinct student_id) from reviewed) as reviewed_submitters,
      (select count(*) from submitted) as submissions,
      (select count(*) from reviewed) as reviewed_submissions,
      (select count(distinct s.student_id) from started s join assessed a using (student_id)) as cohort_starters,
      (select count(distinct s.student_id) from submitted s
        join started w on w.id = s.workspace_id
        join assessed a on a.student_id = s.student_id) as cohort_submitters,
      (select count(*) from submitted s join started w on w.id = s.workspace_id
        join assessed a on a.student_id = s.student_id) as cohort_submissions,
      (select count(*) from submitted s join reviewed r on r.id = s.id
        join started w on w.id = s.workspace_id
        join assessed a on a.student_id = s.student_id) as cohort_reviewed
  ), rates as (
    select jsonb_object_agg(name, jsonb_build_object(
      'numerator', numerator, 'denominator', denominator,
      'percent', case when denominator = 0 then null
        else round(numerator * 100.0 / denominator, 1) end)) as value
    from totals t cross join lateral (values
      ('assessment_completion', t.assessed, t.eligible),
      ('challenge_participation', t.cohort_starters, t.assessed),
      ('submission', t.cohort_submitters, t.cohort_starters),
      ('review_completion', t.cohort_reviewed, t.cohort_submissions)
    ) r(name, numerator, denominator)
  )
  select jsonb_build_object(
    'counts', jsonb_build_object('eligible_students', t.eligible, 'assessed_students', t.assessed,
      'challenge_starters', t.starters, 'submitters', t.submitters,
      'reviewed_submitters', t.reviewed_submitters, 'submissions', t.submissions,
      'reviewed_submissions', t.reviewed_submissions),
    'rates', r.value,
    'participation', jsonb_build_object(
      'eligible_students', t.eligible, 'assessed_students', t.assessed,
      'challenge_starters', t.starters, 'submitters', t.submitters,
      'assessment_completion', r.value->'assessment_completion',
      'challenge_participation', r.value->'challenge_participation',
      'submission', r.value->'submission'))
  from totals t cross join rates r;
$$;
revoke all on function public.fsc_analytics_interval(timestamptz,timestamptz,integer)
  from public, anon, authenticated, service_role;

create function public.fsc_admin_analytics_read(p_actor uuid, p_window_days integer)
returns jsonb language plpgsql security definer set search_path = pg_catalog as $$
declare
  v_end timestamptz := clock_timestamp(); v_start timestamptz;
  eligible bigint; assessed bigint; starters bigint; submitters bigint;
  reviewed_submitters bigint; submissions bigint; reviewed_submissions bigint;
  cohort_starters bigint; cohort_submitters bigint; cohort_submissions bigint;
  cohort_reviewed_submissions bigint;
  v_tracks jsonb; v_interval jsonb; v_grades jsonb; v_trends jsonb;
  v_bucket_start timestamptz; v_bucket_end timestamptz; v_bucket jsonb;
begin
  if not exists (select 1 from public.profiles where id = p_actor and role::text = 'admin') then
    raise exception using errcode = '42501', message = 'FSC_DENIED';
  end if;
  if p_window_days is null or p_window_days not between 1 and 365 then
    raise exception using errcode = '22023', message = 'FSC_INVALID';
  end if;
  v_start := v_end - p_window_days * interval '24 hours';
  select count(*) into eligible from public.profiles
    where role::text in ('student','child') and grade::text is not null
      and btrim(grade::text) ~* '^(Grade[[:space:]]*)?([5-9]|1[0-2])$';
  -- The denominator is current eligible profiles, so the assessed cohort
  -- must be restricted to that same population.
  select count(distinct a.student_id) into assessed
    from public.future_skills_assessments a
    join public.profiles p on p.id = a.student_id
    where a.status = 'completed' and a.completed_at >= v_start and a.completed_at < v_end
      and p.role::text in ('student','child') and p.grade::text is not null
      and btrim(p.grade::text) ~* '^(Grade[[:space:]]*)?([5-9]|1[0-2])$';
  select count(distinct w.student_id) into cohort_starters from public.future_skills_workspaces w
    where w.created_at >= v_start and w.created_at < v_end
      and exists (select 1 from public.future_skills_assessments a
        where a.student_id = w.student_id and a.status = 'completed'
          and a.completed_at >= v_start and a.completed_at < v_end);
  select count(distinct s.student_id), count(*) into cohort_submitters, cohort_submissions
    from public.future_skills_submissions s
    join public.future_skills_workspaces w on w.id = s.workspace_id
    where s.submitted_at >= v_start and s.submitted_at < v_end
      and w.created_at >= v_start and w.created_at < v_end
      and exists (select 1 from public.future_skills_assessments a
        where a.student_id = s.student_id and a.status = 'completed'
          and a.completed_at >= v_start and a.completed_at < v_end);
  select count(distinct s.student_id), count(*) into reviewed_submitters, cohort_reviewed_submissions
    from public.future_skills_reviews r
    join public.future_skills_submissions s on s.id = r.submission_id
    join public.future_skills_workspaces w on w.id = s.workspace_id
    where r.reviewed_at >= v_start and r.reviewed_at < v_end
      and s.submitted_at >= v_start and s.submitted_at < v_end
      and w.created_at >= v_start and w.created_at < v_end
      and exists (select 1 from public.future_skills_assessments a
        where a.student_id = s.student_id and a.status = 'completed'
          and a.completed_at >= v_start and a.completed_at < v_end);
  -- Event totals are independent of when earlier lifecycle events happened.
  select count(distinct w.student_id) into starters
    from public.future_skills_workspaces w
    where w.created_at >= v_start and w.created_at < v_end;
  select count(distinct s.student_id), count(*) into submitters, submissions
    from public.future_skills_submissions s
    where s.submitted_at >= v_start and s.submitted_at < v_end;
  select count(distinct s.student_id), count(*) into reviewed_submitters, reviewed_submissions
    from public.future_skills_reviews r
    join public.future_skills_submissions s on s.id = r.submission_id
    where r.reviewed_at >= v_start and r.reviewed_at < v_end;
  with track_counts as (
    select c.track,
      count(distinct w.student_id) filter (where w.created_at >= v_start and w.created_at < v_end) as starters,
      count(distinct s.student_id) filter (where s.submitted_at >= v_start and s.submitted_at < v_end) as submitters,
      count(distinct s.student_id) filter (where r.reviewed_at >= v_start and r.reviewed_at < v_end) as reviewed,
      count(distinct s.student_id) filter (where r.reviewed_at >= v_start and r.reviewed_at < v_end
        and s.submitted_at >= v_start and s.submitted_at < v_end) as cohort_reviewed
    from (values ('tech_ai'),('creativity'),('communication'),('enterprise'),('analysis'),('collaboration')) c(track)
    left join public.future_skills_workspaces w on w.challenge_key is not null
      and exists (select 1 from public.future_skills_challenge_versions cv
        where cv.challenge_key = w.challenge_key and cv.version = w.challenge_version
          and cv.content->>'track' = c.track)
    left join public.future_skills_submissions s on s.workspace_id = w.id
    left join public.future_skills_reviews r on r.submission_id = s.id
    group by c.track
  )
  select jsonb_object_agg(track, jsonb_build_object(
    'starters', starters, 'submitters', submitters, 'reviewed_submitters', reviewed,
    'review_rate', jsonb_build_object('numerator', cohort_reviewed, 'denominator', submitters,
      'percent', case when submitters = 0 then null else round(cohort_reviewed * 100.0 / submitters, 1) end)
  )) into v_tracks from track_counts;
  v_interval := public.fsc_analytics_interval(v_start, v_end, null);
  select jsonb_object_agg(g::text, public.fsc_analytics_interval(v_start, v_end, g)->'participation')
    into v_grades from generate_series(5, 12) as g;
  v_trends := '[]'::jsonb;
  v_bucket_start := v_start;
  while v_bucket_start < v_end loop
    v_bucket_end := least(v_bucket_start + interval '24 hours', v_end);
    v_bucket := public.fsc_analytics_interval(v_bucket_start, v_bucket_end, null);
    v_trends := v_trends || jsonb_build_array(jsonb_build_object(
      'start', v_bucket_start, 'end', v_bucket_end,
      'counts', v_bucket->'counts', 'rates', v_bucket->'rates'));
    v_bucket_start := v_bucket_end;
  end loop;
  return jsonb_build_object(
    'generated_at', v_end,
    'window', jsonb_build_object('days', p_window_days, 'start', v_start, 'end', v_end),
    'counts', jsonb_build_object('eligible_students', eligible, 'assessed_students', assessed,
      'challenge_starters', starters, 'submitters', submitters,
      'reviewed_submitters', reviewed_submitters, 'submissions', submissions,
      'reviewed_submissions', reviewed_submissions),
    'rates', v_interval->'rates', 'grades', v_grades, 'tracks', v_tracks,
    'trends', v_trends);
end;
$$;
revoke all on function public.fsc_admin_analytics_read(uuid,integer) from public, anon, authenticated;
grant execute on function public.fsc_admin_analytics_read(uuid,integer) to service_role;

create function public.fsc_admin_audit_read(p_actor uuid, p_limit integer, p_before text)
returns jsonb language plpgsql security definer set search_path = pg_catalog as $$
declare v_items jsonb; v_next text; v_before_time timestamptz; v_before_id text;
begin
  if not exists (select 1 from public.profiles where id = p_actor and role::text = 'admin') then
    raise exception using errcode = '42501', message = 'FSC_DENIED';
  end if;
  if p_limit is null or p_limit not between 1 and 100 or (p_before is not null and length(p_before) > 256) then
    raise exception using errcode = '22023', message = 'FSC_INVALID';
  end if;
  if p_before is not null then
    begin
      v_before_time := split_part(p_before, '|', 1)::timestamptz;
      v_before_id := split_part(p_before, '|', 2);
      if v_before_id = '' or split_part(p_before, '|', 3) <> '' then raise exception 'bad cursor'; end if;
    exception when others then
      raise exception using errcode = '22023', message = 'FSC_INVALID';
    end;
  end if;
  with events as (
    select 'challenge:' || challenge_key || ':' || version || ':' || revision as id,
      case when revision = 0 then 'challenge_created' else 'challenge_saved' end as action,
      'challenge' as entity_type, challenge_key as entity_key, version as entity_version, created_at, actor_id
    from public.future_skills_admin_draft_history
    union all
    select 'rubric:' || rubric_id || ':' || version || ':' || revision,
      case when revision = 0 then 'rubric_created' else 'rubric_saved' end,
      'rubric', rubric_id, version, created_at, actor_id from public.future_skills_rubric_draft_history
    union all
    select 'publication:' || kind || ':' || content_key || ':' || version,
      kind || '_published', kind, content_key, version, published_at, actor_id
      from public.future_skills_publication_audit
    union all
    select 'lifecycle:' || id, kind || '_retired', kind, content_key, version, created_at, actor_id
      from public.future_skills_lifecycle_audit
    union all
    select 'review:' || a.review_id, 'submission_reviewed', 'submission',
      a.submission_id::text, w.challenge_version, a.created_at, a.actor_id
      from public.future_skills_review_audit a
      join public.future_skills_submissions s on s.id = a.submission_id
      join public.future_skills_workspaces w
        on w.id = s.workspace_id and w.student_id = s.student_id
  ), page as (
    select * from events
    where p_before is null or (created_at, id) < (v_before_time, v_before_id)
    order by created_at desc, id desc limit p_limit
  )
  select coalesce(jsonb_agg(jsonb_build_object('id', id, 'action', action,
      'entity_type', entity_type, 'entity_key', entity_key,
      'entity_version', entity_version, 'created_at', created_at,
      'actor', jsonb_build_object('id', actor_id, 'display_name', actor_id::text))
      order by created_at desc, id desc), '[]'::jsonb),
    case when count(*) = p_limit then
      (array_agg(created_at::text || '|' || id order by created_at, id))[1]
      else null end
    into v_items, v_next from page;
  return jsonb_build_object('items', v_items, 'next_cursor', v_next);
end;
$$;
revoke all on function public.fsc_admin_audit_read(uuid,integer,text) from public, anon, authenticated;
grant execute on function public.fsc_admin_audit_read(uuid,integer,text) to service_role;

commit;
