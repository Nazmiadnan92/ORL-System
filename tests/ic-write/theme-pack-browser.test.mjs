import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {dirname,resolve} from 'node:path';
import {pathToFileURL} from 'node:url';

const read=file=>readFile(new URL('../../'+file,import.meta.url),'utf8');
const legacyIds=['TAUPE','RUBY','ROSE','PURPLE','OCEAN'];
const ids=['CYBERPUNK','GTA6','BARBIE','LOTR','DUNE','TRON','MATRIX','INTERSTELLAR','HARRY_POTTER','MINECRAFT','GHOST_TSUSHIMA','GOD_OF_WAR','OPPENHEIMER','AVATAR'];

test('theme picker saves named personal themes and fits narrow screens',async()=>{
  const {chromium}=await import(pathToFileURL(resolve(dirname(process.execPath),'../node_modules/playwright/index.mjs')));
  const browser=await chromium.launch({executablePath:'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',headless:true});
  try{
    const page=await browser.newPage({viewport:{width:320,height:844}}),origin='https://theme-ui.invalid';
    await page.route('**/*',async route=>{
      const url=new URL(route.request().url()),name=url.pathname.slice(1)||'index.html';
      if(url.origin!==origin)return route.abort();
      if(name==='config.js')return route.fulfill({contentType:'text/javascript',body:'window.ORL_CONFIG={supabaseUrl:location.origin,supabaseAnonKey:"synthetic"}'});
      if(name==='rest/v1/rpc/orl_maintenance_status')return route.fulfill({json:{enabled:false,message:'',revision:1,expected_end:null}});
      if(!/^(?:[a-z0-9-]+\.(?:css|html|js|mjs)|assets\/[a-z0-9-]+\.(?:png|webp|svg))$/.test(name))return route.abort();
      const type={css:'text/css',html:'text/html',js:'text/javascript',mjs:'text/javascript',png:'image/png',webp:'image/webp',svg:'image/svg+xml'}[name.split('.').at(-1)];
      return route.fulfill({contentType:type,body:await readFile(new URL('../../docs/'+name,import.meta.url))});
    });
    await page.goto(origin+'/');await page.waitForFunction(()=>window.orlMaintenance?.state()?.enabled===false);
    await page.evaluate(()=>{
      token='synthetic';user={role:'WEBMASTER',username:'synthetic',display_name:'Synthetic user'};
      $('#login').hidden=true;$('#app').hidden=false;$('#role').textContent=user.role;
      window.savedTheme='OCEAN';window.themeWrites=[];
      window.rpc=async(name,args)=>{
        if(name==='orl_get_account_settings')return [{...user,theme:savedTheme}];
        if(name==='orl_update_theme'){savedTheme=args.p_theme;themeWrites.push(savedTheme);return savedTheme;}
        throw Error('Unexpected test call: '+name);
      };
      return go('account');
    });
    const choices=page.locator('.theme-options .theme-option');
    assert.equal(await choices.count(),ids.length);
    assert.equal(await page.locator('.theme-option[aria-pressed="true"]').innerText(),'TRON');
    for(const [legacy,expected] of [['TAUPE','DUNE'],['RUBY','HARRY_POTTER'],['ROSE','INTERSTELLAR'],['PURPLE','LOTR'],['OCEAN','TRON']]){
      await page.evaluate(legacy=>{savedTheme=legacy;return go('account')},legacy);
      assert.equal(await page.locator('body').getAttribute('data-theme'),expected);
      assert.equal(await page.locator('.theme-option[aria-pressed="true"]').getAttribute('onclick'),`saveTheme('${expected}')`);
    }
    assert.deepEqual(await page.evaluate(()=>themeWrites),[],'Legacy preferences are not overwritten automatically');
    assert.equal(await page.locator('.theme-colours,.theme-option small,.theme-option strong').count(),0);
    const texts=await choices.allTextContents();assert.equal(texts.some(text=>/#(?:[0-9a-f]{6})|Choose Theme|Selected/i.test(text)),false);
    for(const width of [320,390,740,1280]){
      await page.setViewportSize({width,height:844});
      const overflow=await choices.evaluateAll(buttons=>buttons.some(b=>{const rect=b.getBoundingClientRect();return rect.left<0||rect.right>innerWidth+1||b.scrollWidth>b.clientWidth+1||rect.height<44}));
      assert.equal(overflow,false,`Theme picker at ${width}px`);
      assert.equal(await page.locator('.theme-options').evaluate(el=>getComputedStyle(el).gridTemplateColumns.split(' ').length),width<=800?2:3);
    }
    const artwork=()=>page.evaluate(()=>{
      const painted=(selector,pseudo,file)=>getComputedStyle(document.querySelector(selector),pseudo).backgroundImage.includes(file);
      return [
        painted('#nav',null,'tron-city.webp'),
        painted('header',innerWidth<=950?null:'::before','tron-city.webp'),
        painted('#pageTitle','::after','tron-rider.svg'),
        painted('#nav','::after','tron-rider.svg')
      ];
    });
    const plain=[false,false,false,false],mobile=[true,true,true,true],desktop=[true,true,true,false];
    const themed=await page.evaluate(()=>Promise.all(['tron-city.webp','tron-rider.svg'].map(async file=>{
      const img=new Image();
      img.src='assets/'+file;
      await img.decode();
      return img.naturalWidth;
    })));
    assert.ok(themed[0]>=1600 && themed[1]>0);
    for(const width of [320,390,768,950,951,1101,1280]){
      await page.setViewportSize({width,height:width<=950?844:720});
      for(const role of ['STAFF','ADMIN','WEBMASTER']){
        await page.evaluate(role=>{user.role=role;applyTheme('TRON')},role);
        assert.deepEqual(await artwork(),role==='WEBMASTER'?(width<=950?mobile:desktop):plain,role+' '+width);
      }
      if(width<=950){
        const positions=await page.locator('#nav').evaluate(nav=>{
          const rider=()=>{
            const style=getComputedStyle(nav,'::after');
            // The wheel contact line is 84% down the rotated artwork.
            const y=parseFloat(style.top)+new DOMMatrix(style.transform).m42+parseFloat(style.height)*.84;
            return y-nav.getBoundingClientRect().height/2;
          };
          const badge=document.createElement('i');
          badge.className='nav-badge';
          badge.textContent='1';
          const before=rider();
          nav.querySelector('[data-page="management"]').append(badge);
          const after=rider();
          const fits=nav.parentElement.scrollWidth<=nav.parentElement.clientWidth;
          badge.remove();
          if(!fits)throw Error('TRON drawer overflows horizontally');
          return [before,after];
        });
        assert.ok(Math.abs(positions[0]-98)<1,'TRON road height at '+width);
        assert.equal(positions[0],positions[1],'TRON rider stays on the road when a counter appears at '+width);
      }
      const layout=await page.evaluate(()=>{
        const bar=document.querySelector('#app header'),bike=getComputedStyle(document.querySelector('#pageTitle'),'::after');
        const bikeRight=parseFloat(bike.left)+parseFloat(bike.width);
        const searchLeft=document.querySelector('#quickSearchButton').getBoundingClientRect().left-bar.getBoundingClientRect().left;
        return {overflow:bar.scrollWidth>bar.clientWidth,footer:getComputedStyle(document.querySelector('aside'),'::after').content,
          safe:bike.pointerEvents==='none'&&(innerWidth<=950||bikeRight<=searchLeft)};
      });
      assert.deepEqual(layout,{overflow:false,footer:'none',safe:true},'TRON controls '+width);
    }
    const accents=new Set();
    for(const [index,id] of ids.entries()){
      await choices.nth(index).click();
      await page.waitForFunction(id=>document.body.dataset.theme===id&&document.querySelector('.theme-option[aria-pressed="true"]')?.getAttribute('onclick')===`saveTheme('${id}')`,id);
      assert.deepEqual(await artwork(),id==='TRON'?desktop:plain,id);
      const colours=await page.evaluate(()=>{
        const swatch=document.createElement('span');document.body.append(swatch);
        const colour=variable=>{swatch.style.color=`var(${variable})`;return getComputedStyle(swatch).color};
        const header=getComputedStyle(document.querySelector('#app header'));
        const action=getComputedStyle(document.querySelector('#passwordForm button.primary'));
        const result={ink:colour('--ink'),bg:colour('--bg'),start:colour('--nav-start'),end:colour('--nav-end'),navy:colour('--navy'),blue:colour('--blue'),pale:colour('--pale'),accent:colour('--theme-accent'),header:header.backgroundColor,headerText:header.color,action:action.backgroundColor,actionText:action.color};swatch.remove();return result;
      });
      const contrast=(a,b)=>{const lum=s=>s.match(/[\d.]+/g).slice(0,3).map(Number).map(v=>v/255).map(v=>v<=.04045?v/12.92:((v+.055)/1.055)**2.4).reduce((sum,v,i)=>sum+v*[.2126,.7152,.0722][i],0);const x=lum(a),y=lum(b);return (Math.max(x,y)+.05)/(Math.min(x,y)+.05)};
      assert.ok(contrast(colours.ink,colours.bg)>=4.5,`${id} body contrast`);
      assert.ok(contrast('rgb(255,255,255)',colours.end)>=4.5,`${id} button contrast`);
      assert.ok(contrast('rgb(255,255,255)',colours.navy)>=4.5,`${id} primary contrast`);
      assert.ok(contrast('rgb(255,255,255)',colours.start)>=4.5,`${id} sidebar contrast`);
      assert.ok(contrast('rgb(255,255,255)',colours.blue)>=4.5,`${id} link contrast`);
      assert.ok(contrast(colours.headerText,colours.header)>=4.5,`${id} header contrast`);
      assert.ok(contrast(colours.actionText,colours.action)>=4.5,`${id} action contrast`);
      assert.equal(new Set([colours.end,colours.header,colours.action,colours.bg,colours.accent]).size,5,`${id} five distinct visible colours`);
      accents.add(colours.accent);
      assert.equal(await page.evaluate(()=>localStorage.getItem('orl_theme_synthetic')),id);
    }
    assert.deepEqual(await page.evaluate(()=>themeWrites),ids);
    assert.equal(accents.size,ids.length,'Each theme has a distinct navigation accent');
    await page.evaluate(()=>{user.role='STAFF';return go('account')});
    assert.equal(await page.locator('.theme-option[aria-pressed="true"]').innerText(),'Avatar');
    assert.equal(await choices.count(),14);
  }finally{await browser.close()}
});

test('database theme allowlist supports available and legacy saved themes',async()=>{
 const sql=await read('supabase/085_game_and_film_themes.sql');
 for(const list of [sql.match(/check \(theme in \(([^)]+)\)/)[1],sql.match(/chosen not in \(([^)]+)\)/)[1]]){
  assert.deepEqual([...list.matchAll(/'([^']+)'/g)].map(m=>m[1]),[...legacyIds,...ids]);
 }
 assert.match(sql,/u:=public\.orl_require_session\(p_session_token\)/);
 assert.match(sql,/where id=u\.id/);
});
