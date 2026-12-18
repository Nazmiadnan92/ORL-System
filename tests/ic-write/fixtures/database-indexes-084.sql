\set ON_ERROR_STOP on
begin;
do $fixture$
declare index_name text; plan json;
begin
  if inet_server_addr() is distinct from '127.0.0.1'::inet or inet_server_port()<>55461
    or session_user<>'orl_test_owner' or current_database() !~ '^orl_(admin_ot_080|index_084)_' then
    raise exception 'Disposable local fixture only';
  end if;
  foreach index_name in array array[
    'public.orl_requests_created_by_created_at_idx','public.orl_requests_mrn_normalized_idx',
    'public.orl_requests_completed_by_idx','public.orl_requests_deletion_requested_by_idx',
    'public.orl_requests_ot_hold_by_idx','public.orl_requests_reviewed_by_idx',
    'public.orl_audit_log_user_id_idx','public.orl_sessions_user_id_idx','public.orl_holidays_created_by_idx',
    'public.orl_ot_sessions_updated_by_idx','public.orl_ot_slots_updated_by_idx',
    'orl_private.c2_verification_runs_owner_id_idx','orl_private.c2_verified_identity_request_id_idx',
    'orl_private.c3_reveal_lease_request_id_idx','orl_private.c6_cutover_receipt_verification_run_id_idx'
  ] loop
    assert exists(select from pg_index where indexrelid=to_regclass(index_name) and indisvalid and indisready),
      'Missing or invalid reviewed index: '||index_name;
  end loop;
  assert not exists(
    select from pg_constraint c join pg_class t on t.oid=c.conrelid
    join pg_namespace n on n.oid=t.relnamespace
    where c.contype='f' and n.nspname in ('public','orl_private') and array_length(c.conkey,1)=1
    and not exists(select from pg_index i where i.indrelid=t.oid and i.indisvalid and i.indisready
      and i.indpred is null and i.indkey[0]=c.conkey[1])
  ),'Every single-column foreign key must have a covering index';
  assert exists(select from pg_index where indexrelid='orl_private.request_identity_search_idx'::regclass and indisvalid),
    'Protected exact IC search index must remain valid';
  -- Force the planner to consider indexes on the small synthetic test database.
  perform set_config('enable_seqscan','off',true);
  execute 'explain (format json) select id from public.orl_requests where lower(trim(mrn))=''synthetic-index-check-084''' into plan;
  assert plan::text like '%orl_requests_mrn_normalized_idx%', 'Normalized MRN lookup must be indexable';
  execute 'explain (format json) select id from public.orl_requests where created_by=''00000000-0000-0000-0000-000000000000''::uuid order by created_at desc' into plan;
  assert plan::text like '%orl_requests_created_by_created_at_idx%', 'Staff request lookup must be indexable';
end $fixture$;
rollback;
