// Server owns expiry. Only trusted user interaction or Stay Signed In renews it.
(function(root){
  'use strict';
  const limits={STAFF:120*60*1000,ADMIN:15*60*1000,WEBMASTER:5*60*1000};
  const warningMs=60*1000,touchInterval=15*1000;

  function create({getSession,call,render,expire,clock=root}){
    const now=()=>clock.Date.now();
    let session=null,deadline=0,interval=null,inflight=null,verified=false;
    let lastSent=0,pendingActivity=0,warning=false,forced=false,failed=false,expiryCheckAt=null;
    const current=()=>{const actor=getSession();return session&&actor?.token===session.token&&actor.role===session.role};
    function stop(){
      if(interval!==null)clock.clearInterval(interval);
      interval=null;session=null;inflight=null;warning=false;forced=false;failed=false;expiryCheckAt=null;
      render(null);
    }
    function expireNow(){
      if(!current())return stop();
      const owner=session.token;stop();expire(owner);
    }
    function updateWarning(){
      if(!current())return stop();
      const remaining=deadline-now();
      warning=remaining<=warningMs;
      render(warning?{seconds:Math.max(0,Math.ceil(remaining/1000)),busy:!!inflight||remaining<=0,failed}:null);
    }
    function request(touch){
      if(!current()||inflight)return;
      const owner=session,started=now();
      lastSent=started;
      const activity=pendingActivity;
      if(touch){forced=false;pendingActivity=0;}
      failed=false;
      const job=Promise.resolve().then(()=>call(owner.token,touch));
      inflight=job;
      job.then(result=>{
        if(session!==owner||!current())return;
        if(result?.active===false){expireNow();return;}
        const remaining=Number(result?.remaining_ms);
        if(result?.active!==true||!Number.isFinite(remaining)||remaining<0||remaining>limits[owner.role]+1000)throw Error('Invalid session status');
        // Count from request start to avoid extending the server deadline by network latency.
        deadline=started+remaining;verified=true;failed=false;
        if(deadline>now())expiryCheckAt=null;
      }).catch(()=>{
        if(session!==owner||!current())return;
        if(expiryCheckAt!==null){expireNow();return;}
        failed=true;
        if(touch&&activity&&now()-activity<=2*touchInterval)pendingActivity=Math.max(pendingActivity,activity);
      }).finally(()=>{
        if(session!==owner||inflight!==job)return;
        inflight=null;tick();
      });
    }
    function tick(){
      if(!current())return stop();
      if(now()>=deadline){
        // Another tab may have renewed the same session. Confirm with the server
        // without touching activity, and fail closed if the check stalls.
        if(expiryCheckAt===null)expiryCheckAt=now();
        if(now()-expiryCheckAt>=5000)return expireNow();
        if(!inflight)request(false);
        updateWarning();return;
      }
      if(!inflight){
        // Delayed callbacks from background/suspended tabs cannot renew old activity.
        if(forced){request(true);}
        else if(pendingActivity&&now()-pendingActivity<=2*touchInterval&&now()-lastSent>=touchInterval){request(true);}
        else if(!verified&&now()-lastSent>=touchInterval){request(false);}
      }
      updateWarning();
    }
    function start(){
      const next=getSession();
      if(!next?.token||!limits[next.role])return stop();
      if(session?.token===next.token&&session.role===next.role)return;
      stop();session={...next};deadline=now()+limits[next.role];
      verified=false;lastSent=0;pendingActivity=0;
      request(false);interval=clock.setInterval(tick,1000);
    }
    function activity(){
      if(!current()||warning)return;
      if(now()>=deadline)return tick();
      pendingActivity=now();tick();
    }
    function stay(){
      if(!current()||!warning)return;
      if(now()>=deadline)return tick();
      forced=true;tick();
    }
    function resume(){
      if(!current())return;
      if(now()>=deadline)return tick();
      if(!inflight&&!forced&&now()-lastSent>=touchInterval)request(false);
      tick();
    }
    return {start,stop,activity,stay,resume,expireNow};
  }

  function attach(options){
    const doc=root.document,overlay=doc.createElement('div');
    overlay.id='idleSessionWarning';overlay.hidden=true;
    overlay.innerHTML='<section role="alertdialog" aria-modal="true" aria-labelledby="idleSessionTitle" tabindex="-1"><h2 id="idleSessionTitle">Session about to expire</h2><p>Your session will sign out due to inactivity in <strong id="idleSessionSeconds">60</strong> seconds.</p><p>Stay signed in to continue your work.</p><p id="idleSessionMessage" role="status"></p><button type="button" class="primary" id="idleSessionStay">Stay Signed In</button></section>';
    doc.body.append(overlay);
    const seconds=overlay.querySelector('#idleSessionSeconds'),message=overlay.querySelector('#idleSessionMessage'),stay=overlay.querySelector('button');
    const dialog=overlay.querySelector('section');let previousFocus=null;
    const controller=create({...options,render(state){
      const wasHidden=overlay.hidden;overlay.hidden=!state;
      if(!state){if(!wasHidden&&previousFocus?.isConnected)previousFocus.focus();previousFocus=null;return;}
      seconds.textContent=state.seconds;
      stay.disabled=state.busy;message.textContent=state.failed?'Unable to extend your session. Check the connection and try again.':'';
      if(wasHidden){previousFocus=doc.activeElement;(stay.disabled?dialog:stay).focus();}
    }});
    stay.onclick=()=>controller.stay();
    for(const name of ['pointerdown','mousedown','touchstart','keydown','input','wheel']){
      doc.addEventListener(name,event=>{if(event.isTrusted&&!event.target.closest?.('#idleSessionWarning'))controller.activity();},{capture:true,passive:true});
    }
    doc.addEventListener('keydown',event=>{
      if(!overlay.hidden&&event.key==='Tab'){event.preventDefault();(stay.disabled?dialog:stay).focus();}
    },true);
    doc.addEventListener('visibilitychange',()=>{if(!doc.hidden)controller.resume();});
    root.addEventListener('pageshow',()=>controller.resume());
    root.addEventListener('focus',()=>controller.resume());
    return controller;
  }
  root.OrlIdleSession=Object.freeze({create,attach});
})(window);
