-- Add covering indexes for the previously unindexed foreign keys and exact MRN lookups.
-- Keep the protected identity search index and all existing query/permission logic.
begin;
set local lock_timeout='3s';
set local statement_timeout='30s';

-- Staff request listing also orders by creation date.
create index orl_requests_created_by_created_at_idx on public.orl_requests (created_by, created_at desc);
-- Matches lower(trim(mrn)) and lower(btrim(mrn)) in reviewed case operations.
create index orl_requests_mrn_normalized_idx on public.orl_requests (lower(btrim(mrn)));

create index orl_requests_completed_by_idx on public.orl_requests (completed_by);
create index orl_requests_deletion_requested_by_idx on public.orl_requests (deletion_requested_by);
create index orl_requests_ot_hold_by_idx on public.orl_requests (ot_hold_by);
create index orl_requests_reviewed_by_idx on public.orl_requests (reviewed_by);
create index orl_audit_log_user_id_idx on public.orl_audit_log (user_id);
create index orl_sessions_user_id_idx on public.orl_sessions (user_id);
create index orl_holidays_created_by_idx on public.orl_holidays (created_by);
create index orl_ot_sessions_updated_by_idx on public.orl_ot_sessions (updated_by);
create index orl_ot_slots_updated_by_idx on public.orl_ot_slots (updated_by);

create index c2_verification_runs_owner_id_idx on orl_private.c2_verification_runs (owner_id);
create index c2_verified_identity_request_id_idx on orl_private.c2_verified_identity (request_id);
create index c3_reveal_lease_request_id_idx on orl_private.c3_reveal_lease (request_id);
create index c6_cutover_receipt_verification_run_id_idx on orl_private.c6_cutover_receipt (verification_run_id);

commit;
