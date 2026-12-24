-- Add OT metadata to the existing Webmaster-only record readers.
begin;
set local lock_timeout='5s';
do $migration$
declare
  finder regprocedure:='orl_private.c1_read_orl_db_find_patient(uuid,text)'::regprocedure;
  duplicates regprocedure:='orl_private.c1_read_orl_db_duplicates(uuid)'::regprocedure;
  definition text;
  original text;
begin
  if (select md5(replace(prosrc,chr(13),'')) from pg_proc where oid=finder) is distinct from '88185a1c542b220a43ff06d051b85c3a'
    or (select md5(replace(prosrc,chr(13),'')) from pg_proc where oid=duplicates) is distinct from '764e0ad7eeec9db5f165ee3d7af7a74c' then
    raise exception '090: Database Management reader baseline differs';
  end if;

  definition:=replace(pg_get_functiondef(finder),chr(13),'');
  original:=$old$'slot_number',sl.slot_number) order by r.created_at desc) from public.orl_requests r left join public.orl_ot_slots sl on sl.id=r.assigned_slot_id$old$;
  if position(original in definition)=0 then raise exception '090: patient finder projection missing'; end if;
  execute replace(definition,original,$new$'slot_number',sl.slot_number,'requested_ot_date',r.requested_ot_date) order by r.created_at desc) from public.orl_requests r left join public.orl_ot_slots sl on sl.id=r.assigned_slot_id and sl.request_id=r.id$new$);

  definition:=replace(pg_get_functiondef(duplicates),chr(13),'');
  original:=$old$'diagnosis',r.diagnosis,'status',r.status,'created_at',r.created_at) payload
   from public.orl_requests r$old$;
  if position(original in definition)=0 then raise exception '090: duplicate detector projection missing'; end if;
  execute replace(definition,original,$new$'diagnosis',r.diagnosis,'status',r.status,'created_at',r.created_at,
     'ot_date',s.ot_date,'slot_type',sl.slot_type,'slot_number',sl.slot_number,'requested_ot_date',r.requested_ot_date) payload
   from public.orl_requests r
   left join public.orl_ot_slots sl on sl.id=r.assigned_slot_id and sl.request_id=r.id
   left join public.orl_ot_sessions s on s.id=sl.session_id$new$);
end $migration$;
commit;
