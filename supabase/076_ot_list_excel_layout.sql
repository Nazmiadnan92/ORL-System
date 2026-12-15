-- Restore the Excel layout and store the additional fields in the existing print draft.
begin;
set local lock_timeout='5s';
do $$
begin
 if not exists(select 1 from pg_proc
  where oid=to_regprocedure('public.orl_ot_list_draft_save(uuid,uuid,uuid,bigint,text,uuid,jsonb)')
   and prosecdef and proconfig @> array['search_path=""']
   and md5(replace(prosrc,chr(13),''))='5a70eb3d7e09006c3cdc588f38a344ad') then
  raise exception '076: The reviewed 075 OT List save function is required.';
 end if;
end $$;

create or replace function public.orl_ot_list_draft_save(p_session_token uuid,p_session_id uuid,p_generation uuid,
 p_revision bigint,p_field text,p_request_id uuid,p_value jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare actor public.orl_users; day public.orl_ot_sessions; draft orl_private.ot_list_draft;
 content jsonb; revision bigint; role_key text; clean_names jsonb; clean_value jsonb; layout jsonb; layout_key text; layout_text text;
begin
 actor:=public.orl_require_session(p_session_token);
 if actor.role is distinct from 'WEBMASTER' then raise exception 'Webmaster access required.' using errcode='42501'; end if;
 perform orl_private.c1_check_generation(p_generation);
 if p_revision is null or p_revision not between 0 and 9007199254740990 or p_value is null or octet_length(p_value::text)>7000 then
  raise exception 'Invalid OT List change.';
 end if;
 select * into day from public.orl_ot_sessions where id=p_session_id for update nowait;
 if not found then raise exception 'OT session not found.'; end if;
 select * into draft from orl_private.ot_list_draft where session_id=p_session_id and generation=p_generation;
 revision:=coalesce(draft.revision,0);
 content:=coalesce(draft.content,'{"paramedic":"","note":null,"cases":{}}'::jsonb);
 if revision<>p_revision then raise exception 'This OT List was updated elsewhere. Reload and review before saving.'; end if;
 case p_field
 when 'paramedic','note' then
  if p_request_id is not null or jsonb_typeof(p_value)<>'string'
   or length(p_value#>>'{}')>(case when p_field='paramedic' then 48 else 500 end) then raise exception 'Invalid OT List text.'; end if;
  clean_value:=to_jsonb(orl_private.c1_redact_text(btrim(p_value#>>'{}')));
  content:=jsonb_set(content,array[p_field],clean_value);
 when 'case' then
  -- Lock the selected booking while checking its current assignment. A moved or
  -- held case cannot accept a stale print edit for this OT date.
  perform 1 from public.orl_ot_slots sl join public.orl_requests r on r.id=sl.request_id and r.assigned_slot_id=sl.id
   where sl.session_id=p_session_id and r.id=p_request_id and sl.status in('RESERVED','CONFIRMED')
    and r.status not in('CANCELLED','REJECTED') and not r.ot_hold for share of sl,r nowait;
  if not found then raise exception 'This patient is no longer on this OT List. Reload and review.'; end if;
  if jsonb_typeof(p_value)<>'object' or not (p_value ?& array['specialists','officers','remark'])
   or p_value-array['specialists','officers','remark','layout']<>'{}'::jsonb
   or jsonb_typeof(p_value->'remark')<>'string' or length(p_value->>'remark')>500 then raise exception 'Invalid patient print details.'; end if;
  clean_value:=jsonb_build_object('remark',orl_private.c1_redact_text(btrim(p_value->>'remark')));
  foreach role_key in array array['specialists','officers'] loop
   if jsonb_typeof(p_value->role_key)<>'array' then raise exception 'Invalid OT team.'; end if;
   if jsonb_array_length(p_value->role_key)>6 or exists(select 1 from jsonb_array_elements(p_value->role_key) name
    where jsonb_typeof(name)<>'string' or length(btrim(name#>>'{}')) not between 1 and 48) then raise exception 'Enter up to six names per OT team role.'; end if;
   select coalesce(jsonb_agg(orl_private.c1_redact_text(btrim(value#>>'{}')) order by ordinality),'[]'::jsonb) into clean_names
    from jsonb_array_elements(p_value->role_key) with ordinality;
   clean_value:=jsonb_set(clean_value,array[role_key],clean_names);
  end loop;
  -- Cached 075 clients can continue editing the team and print remark.
  layout:=content->'cases'->p_request_id::text->'layout';
  if p_value ? 'layout' then
   if jsonb_typeof(p_value->'layout') is distinct from 'object'
    or (p_value->'layout')-array['ward','sex','weight','duration','anaesthesia','blood']<>'{}'::jsonb then
    raise exception 'Invalid OT sheet details.';
   end if;
   layout:='{}'::jsonb;
   for layout_key,layout_text in select key,value#>>'{}' from jsonb_each(p_value->'layout') loop
    if jsonb_typeof(p_value->'layout'->layout_key) is distinct from 'string' or length(layout_text)>30 then
     raise exception 'OT sheet details must be no more than 30 characters per field.';
    end if;
    layout_text:=btrim(layout_text);
    if layout_key='duration' and layout_text<>'' and layout_text !~ '^[0-9]{2,3}:[0-5][0-9]$' then
     raise exception 'Enter estimated duration in MM:SS, for example 60:00.';
    end if;
    layout:=jsonb_set(layout,array[layout_key],to_jsonb(orl_private.c1_redact_text(layout_text)));
   end loop;
  end if;
  if layout is not null then clean_value:=clean_value||jsonb_build_object('layout',layout); end if;
  content:=jsonb_set(content,array['cases',p_request_id::text],clean_value);
 else raise exception 'Unknown OT List field.';
 end case;
 if content is distinct from coalesce(draft.content,'{"paramedic":"","note":null,"cases":{}}'::jsonb) then
  revision:=revision+1;
  insert into orl_private.ot_list_draft values(p_session_id,p_generation,revision,content)
   on conflict(session_id) do update set generation=excluded.generation,revision=excluded.revision,content=excluded.content;
  insert into public.orl_audit_log(user_id,user_name,user_role,action,record_type,record_id,details)
   values(actor.id,actor.display_name,actor.role,'OT_LIST_DRAFT_UPDATED','OT_SESSION',p_session_id::text,
    jsonb_build_object('ot_date',day.ot_date,'field',p_field,'request_id',p_request_id,'revision',revision)::text);
 end if;
 return jsonb_build_object('session_id',p_session_id,'generation',p_generation,'revision',revision,'content',content);
end $$;

notify pgrst,'reload schema';
commit;
