-- Use a start/end clock range for new OT List times and retain older saved values.
begin;
set local lock_timeout='5s';
do $$
declare
 target regprocedure:=to_regprocedure('public.orl_ot_list_draft_save(uuid,uuid,uuid,bigint,text,uuid,jsonb)');
 definition text;
 old_part text:=$old$    if layout_key='duration' and layout_text<>'' and layout_text !~ '^[0-9]{2,3}:[0-5][0-9]$' then
     raise exception 'Enter estimated duration in MM:SS, for example 60:00.';
    end if;$old$;
 new_part text:=$new$    if layout_key='duration' then
     layout_text:=regexp_replace(upper(layout_text),'\s*-\s*','-','g');
     if layout_text<>'' and layout_text is distinct from (content#>>array['cases',p_request_id::text,'layout','duration'])
      and layout_text !~ '^([01][0-9]|2[0-3])[0-5][0-9]H-([01][0-9]|2[0-3])[0-5][0-9]H$' then
      raise exception 'Enter the start and end times, e.g. 0800H-0930H.';
     end if;
    end if;$new$;
begin
 if not exists(select 1 from pg_proc where oid=target and prosecdef and proconfig @> array['search_path=""']
  and md5(replace(prosrc,chr(13),''))='a771267a21752a939dd93b549fabb107') then
  raise exception '077: The reviewed 076 OT List save function is required.';
 end if;
 definition:=replace(pg_get_functiondef(target),chr(13),'');
 if (length(definition)-length(replace(definition,old_part,'')))<>length(old_part) then
  raise exception '077: OT time validation could not be found safely.';
 end if;
 execute replace(definition,old_part,new_part);
end $$;
notify pgrst,'reload schema';
commit;
