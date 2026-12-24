-- Expose the requested Slot In date to the existing protected statistics reader.
begin;
set local lock_timeout='5s';
do $migration$
declare
  reader regprocedure:='orl_private.c1_read_orl_subspecialty_statistics(uuid,date,date,text,text,text,text,integer)'::regprocedure;
  definition text;
  original text:='r.status,r.postpone_count,r.created_at,r.assigned_slot_id,r.created_by,';
begin
  if (select md5(replace(prosrc,chr(13),'')) from pg_proc where oid=reader) is distinct from '6416fd888bcceae7d5da94e68c8a1b5e' then
    raise exception '088: statistics reader baseline differs';
  end if;
  definition:=pg_get_functiondef(reader);
  if position(original in definition)=0 then raise exception '088: statistics projection missing'; end if;
  execute replace(definition,original,original||'r.requested_ot_date,');
end $migration$;
commit;
