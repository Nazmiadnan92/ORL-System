-- Expose the existing Hold flag on protected case reads. No stored state changes.
begin;
set local lock_timeout='5s';
do $migration$
declare
  reader record;
  definition text;
  function_id regprocedure;
begin
  for reader in select * from (values
    ('orl_private.c1_read_orl_db_duplicates(uuid)','966a55372052e86bb74973ba27fd9c30',$old$'status',r.status,$old$,$new$'status',r.status,'ot_hold',r.ot_hold,$new$),
    ('orl_private.c1_read_orl_db_find_patient(uuid,text)','39923a67708dc1bf9488a9ec23aa7e16',$old$'status',r.status,$old$,$new$'status',r.status,'ot_hold',r.ot_hold,$new$),
    ('orl_private.c1_read_orl_get_deletions(uuid)','1a801e50e9a4d8137bc2ecfc5fdb8aad',$old$'status',r.status,$old$,$new$'status',r.status,'ot_hold',r.ot_hold,$new$),
    ('orl_private.c1_read_orl_get_postponed(uuid)','3afcbb1581f5daf9a5e7b7bc62e81fd5',$old$'status',r.status,$old$,$new$'status',r.status,'ot_hold',r.ot_hold,$new$),
    ('orl_private.c1_read_orl_get_requests(uuid)','929d43b4af32dc0f4df2a8e39a8d56ca',$old$'status',r.status,$old$,$new$'status',r.status,'ot_hold',r.ot_hold,$new$),
    ('orl_private.c1_read_orl_subspecialty_statistics(uuid,date,date,text,text,text,text,integer)','8a891acd898f895fb76934c221098fb5',$old$r.status,r.postpone_count,$old$,$new$r.status,r.postpone_count,r.ot_hold,$new$),
    ('public.orl_ic_c6_find_patient(uuid,text,text,text)','db9c0a4f6edbc848d5bdd742ebe89399',$old$'status',m.status,$old$,$new$'status',m.status,'ot_hold',m.ot_hold,$new$),
    ('orl_private.c1_read_orl_find_patient_search(uuid,text)','957cd542ea4524f7afc840537eab644c',$old$'status', m.status,$old$,$new$'status', m.status,'ot_hold',m.ot_hold,$new$),
    ('public.orl_check_duplicate_request(uuid,text,text)','263b1b9869f6ecfd35a0116fbce4a7c6',$old$'status',r.status,$old$,$new$'status',r.status,'ot_hold',r.ot_hold,$new$)
  ) as projections(signature,fingerprint,original,replacement) loop
    function_id:=to_regprocedure(reader.signature);
    if (select md5(replace(prosrc,chr(13),'')) from pg_proc where oid=function_id) is distinct from reader.fingerprint then
      raise exception '091: case reader baseline differs for %',reader.signature;
    end if;
    definition:=pg_get_functiondef(function_id);
    if position(reader.original in definition)=0 then raise exception '091: case status projection missing'; end if;
    definition:=replace(definition,reader.original,reader.replacement);
    if reader.signature like 'orl_private.c1_read_orl_subspecialty_statistics(%' then
      definition:=replace(definition,$old$p_status not in('ACTIVE','PENDING',$old$,$new$p_status not in('ACTIVE','OT_HOLD','PENDING',$new$);
      definition:=replace(definition,$old$or (p_status='PENDING' and status='CONFIRMED')$old$,
        $new$or (p_status='OT_HOLD' and ot_hold)
    or (p_status='PENDING' and status='CONFIRMED')$new$);
      if position($check$p_status='OT_HOLD' and ot_hold$check$ in definition)=0 or
        position($check$p_status not in('ACTIVE','OT_HOLD','PENDING',$check$ in definition)=0 then
        raise exception '091: OT Hold filter failed validation';
      end if;
    end if;
    execute definition;
  end loop;
end $migration$;
commit;
