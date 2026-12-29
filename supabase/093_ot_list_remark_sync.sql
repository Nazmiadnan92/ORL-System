-- OT List: a print-only edit follows its own request's clinical remark.
-- Existing drafts and patient records are left intact. Only the preview is projected.
begin;
set local lock_timeout='5s';
do $migration$
declare
 load_fn regprocedure:='public.orl_ot_list_draft(uuid,uuid,uuid)'::regprocedure;
 save_fn regprocedure:='public.orl_ot_list_draft_save(uuid,uuid,uuid,bigint,text,uuid,jsonb)'::regprocedure;
 get_sql text:=replace(pg_get_functiondef(load_fn),chr(13),'');
 save_sql text:=replace(pg_get_functiondef(save_fn),chr(13),'');
 old_save text:=save_sql;
begin
 if not exists(select from pg_proc where oid=load_fn and md5(replace(prosrc,chr(13),''))='320dbfd9440e6a12de7f801857b20488'
   and prosecdef and proconfig @> array['search_path=""'])
 or not exists(select from pg_proc where oid=save_fn and md5(replace(prosrc,chr(13),''))='f149d33fe30a9b6059016a32d75bd8fb'
   and prosecdef and proconfig @> array['search_path=""']) then
  raise exception '093: unexpected OT List function versions';
 end if;

 -- Only the server computes the fingerprint. No additional clinical text in the draft.
 save_sql:=replace(save_sql,'perform 1 from public.orl_ot_slots sl join public.orl_requests r',
   'select r.id,r.remark,r.updated_at into booking from public.orl_ot_slots sl join public.orl_requests r');
 save_sql:=replace(save_sql,'declare actor public.orl_users;', 'declare booking record; actor public.orl_users;');
 save_sql:=replace(save_sql,$a$p_value-array['specialists','officers','remark','layout']$a$,
   $b$p_value-array['specialists','officers','remark','layout','sourceVersion']$b$);
 save_sql:=replace(save_sql,$a$  foreach role_key in array$a$,$b$  if p_value ? 'sourceVersion' and (p_value->>'sourceVersion')::timestamptz is distinct from booking.updated_at then
   raise exception 'Patient updated. Reopen the OT List and review the latest remark before saving.';
  end if;
  clean_value:=clean_value||jsonb_build_object('remarkBasis',
   encode(extensions.digest(booking.id::text||coalesce(booking.remark,''),'sha256'),'hex'));
  foreach role_key in array$b$);
 save_sql:=replace(save_sql,$a$ return jsonb_build_object('session_id',p_session_id,'generation',p_generation,'revision',revision,'content',content);$a$,
   $b$ return public.orl_ot_list_draft(p_session_token,p_session_id,p_generation);$b$);

 -- Legacy drafts have no fingerprint. Use only this case's latest audited edit.
 -- A later booking edit or missing history requires a review, preserving both notes.
 get_sql:=replace(get_sql,$a$ return jsonb_build_object('session_id',p_session_id,$a$,
 $b$ if draft.content is not null then
  draft.content:=jsonb_set(draft.content,'{cases}',coalesce((
   select jsonb_object_agg(entry.key,(entry.value-'remarkBasis')||jsonb_build_object('reviewRemark',
    case when entry.value ? 'remarkBasis' then entry.value->>'remarkBasis' is distinct from
     encode(extensions.digest(r.id::text||coalesce(r.remark,''),'sha256'),'hex')
    else coalesce(r.updated_at>(select max(a.occurred_at) from public.orl_audit_log a
      where a.action='OT_LIST_DRAFT_UPDATED' and a.record_id=p_session_id::text
      and case when pg_input_is_valid(a.details,'jsonb') then
       a.details::jsonb->>'field'='case' and a.details::jsonb->>'request_id'=entry.key else false end),true)
    end))
   from jsonb_each(draft.content->'cases') entry
   left join public.orl_requests r on r.id=entry.key::uuid
  ),'{}'::jsonb));
 end if;
 return jsonb_build_object('session_id',p_session_id,$b$);
 if strpos(get_sql,'reviewRemark')=0 or strpos(save_sql,'into booking')=0 or strpos(save_sql,'remarkBasis')=0 or strpos(save_sql,'booking record;')=0
  or strpos(save_sql,'''layout'',''sourceVersion''')=0
  or strpos(save_sql,'public.orl_ot_list_draft(p_session_token')=0 or save_sql=old_save then
  raise exception '093: OT List guards do not match';
 end if;
 execute get_sql;
 execute save_sql;
end $migration$;
notify pgrst,'reload schema';
commit;