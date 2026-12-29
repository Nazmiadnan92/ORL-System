-- Disposable test only. No production accounts or patient data.
begin;
do $qa$
declare wm uuid:=gen_random_uuid(); day uuid:=gen_random_uuid(); r uuid:=gen_random_uuid(); s uuid:=gen_random_uuid();
 g uuid:=gen_random_uuid(); obj jsonb; k text:=r::text; ver timestamptz:='2026-01-12 15:30+08';
 item jsonb:='{"specialists":["Dr Fixture"],"officers":[],"remark":"Print edit","layout":{"ward":"6A","duration":"0800H-0900H"}}';
begin
 if inet_server_addr() is distinct from '127.0.0.1'::inet or session_user<>'orl_test_owner' or inet_server_port()<>55593 then raise exception 'Local only';end if;
 insert into public.orl_users(id,role,display_name) values(wm,'ADMIN','Synthetic');
 insert into public.orl_ot_sessions(id,ot_date) values(day,'2026-12-30');
 insert into public.orl_requests(id,assigned_slot_id,status,ot_hold,remark,updated_at) values(r,s,'SCHEDULED',false,'Old clinical',ver);
 insert into public.orl_ot_slots(id,session_id,request_id,status) values(s,day,r,'CONFIRMED');
 insert into orl_private.ot_list_draft values(day,g,1,jsonb_build_object('cases',jsonb_build_object(k,item),'paramedic','','note',null));
 insert into public.orl_audit_log(action,record_id,occurred_at,details) values('OT_LIST_DRAFT_UPDATED',day::text,ver-interval '1 day',jsonb_build_object('field','case','request_id',k)::text);
 set local role anon;
 obj:=public.orl_ot_list_draft(wm,day,g);
 assert obj#>>array['content','cases',k,'reviewRemark']='true';
 obj:=public.orl_ot_list_draft_save(wm,day,g,1,'case',r,item||jsonb_build_object('sourceVersion',ver));
 assert obj#>>array['content','cases',k,'reviewRemark']='false';
 assert obj->>'revision'='2';
 assert not (obj#>array['content','cases',k])?'remarkBasis';
 reset role;
 update public.orl_requests set updated_at=ver+interval '1 hour' where id=r;
 assert public.orl_ot_list_draft(wm,day,g)#>>array['content','cases',k,'reviewRemark']='false';
 update public.orl_requests set updated_at=ver+interval '2 hours',remark='Latest clinical' where id=r;
 set local role anon;
 obj:=public.orl_ot_list_draft_save(wm,day,g,2,'note',null,'"OT day"');
 assert obj#>>array['content','cases',k,'reviewRemark']='true';
 assert obj#>>array['content','cases',k,'remark']='Print edit';
 assert obj#>>array['content','cases',k,'layout','ward']='6A';
 begin
   perform public.orl_ot_list_draft_save(wm,day,g,3,'case',r,item||jsonb_build_object('sourceVersion',ver));
   raise exception 'Stale edit accepted';
 exception when raise_exception then if sqlerrm not like 'Patient updated%' then raise;end if;end;
 obj:=public.orl_ot_list_draft_save(wm,day,g,3,'case',r,item||jsonb_build_object('sourceVersion',ver+interval '2 hours','remark','Fresh print'));
 assert obj#>>array['content','cases',k,'reviewRemark']='false';
 reset role;
 assert (select remark='Latest clinical' from public.orl_requests where id=r);
 update public.orl_requests set remark=null where id=r;
 assert public.orl_ot_list_draft(wm,day,g)#>>array['content','cases',k,'reviewRemark']='true';
 update public.orl_users set role='STAFF' where id=wm;
 begin perform public.orl_ot_list_draft(wm,day,g);raise exception 'Staff allowed';
 exception when insufficient_privilege then null;end;
end $qa$;
rollback;
