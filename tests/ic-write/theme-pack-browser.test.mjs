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
    const navigation=()=>page.evaluate(()=>{
      const image=(selector,pseudo)=>getComputedStyle(document.querySelector(selector),pseudo).backgroundImage;
      const drawer=document.querySelector('aside'),bar=document.querySelector('#app header');
      const surfaces=[image('aside'),image('#nav'),image('#nav','::after'),image('#app header'),
        image('#app header','::before'),image('#app header','::after'),image('#pageTitle','::after')];
      return {
        images:surfaces.filter(s=>s.includes('url(')),
        overflow:bar.scrollWidth>bar.clientWidth+1||drawer.scrollWidth>drawer.clientWidth+1,
        base:getComputedStyle(document.body).backgroundColor
      };
    });
    for(const width of [320,390,768,950,951,1101,1280]){
      await page.setViewportSize({width,height:width<=950?844:720});
      for(const role of ['STAFF','ADMIN','WEBMASTER']){
        await page.evaluate(role=>{user.role=role;applyTheme('TRON')},role);
        assert.deepEqual(await navigation(),{images:[],overflow:false,base:'rgb(237, 247, 250)'},role+' '+width);
      }
    }
    const accents=new Set(),dates=new Set();
    for(const [index,id] of ids.entries()){
      await choices.nth(index).click();
      await page.waitForFunction(id=>document.body.dataset.theme===id&&document.querySelector('.theme-option[aria-pressed="true"]')?.getAttribute('onclick')===`saveTheme('${id}')`,id);
      assert.deepEqual((await navigation()).images,[],id);
      const colours=await page.evaluate(()=>{
        const swatch=document.createElement('span');document.body.append(swatch);
        const colour=variable=>{swatch.style.color=`var(${variable})`;return getComputedStyle(swatch).color};
        const header=getComputedStyle(document.querySelector('#app header'));
        const active=getComputedStyle(document.querySelector('#nav button.active'));
        const action=getComputedStyle(document.querySelector('#passwordForm button.primary'));
        const sidebar=getComputedStyle(document.querySelector('#app aside'));
        const result={bar:header.backgroundImage,barEnd:colour('--theme-header-end'),gradient:sidebar.backgroundImage,date:colour('--theme-date'),active:active.color,ink:colour('--ink'),bg:colour('--bg'),start:colour('--nav-start'),end:colour('--nav-end'),navy:colour('--navy'),blue:colour('--blue'),pale:colour('--pale'),accent:active.backgroundColor,header:header.backgroundColor,headerText:header.color,action:action.backgroundColor,actionText:action.color};swatch.remove();return result;
      });
      const contrast=(a,b)=>{const lum=s=>s.match(/[\d.]+/g).slice(0,3).map(Number).map(v=>v/255).map(v=>v<=.04045?v/12.92:((v+.055)/1.055)**2.4).reduce((sum,v,i)=>sum+v*[.2126,.7152,.0722][i],0);const x=lum(a),y=lum(b);return (Math.max(x,y)+.05)/(Math.min(x,y)+.05)};
      assert.ok(colours.gradient.includes('linear-gradient(')&&colours.gradient.includes(colours.start)&&colours.gradient.includes(colours.end),id+' sidebar gradient');
      assert.ok(colours.bar.includes('linear-gradient(90deg')&&colours.bar.includes(colours.header)&&colours.bar.includes(colours.barEnd),id+' horizontal header gradient');
      assert.notEqual(colours.header,colours.barEnd,id+' two header tones');
      assert.ok(contrast(colours.headerText,colours.barEnd)>=4.5,id+' account controls contrast');
      assert.notEqual(colours.start,colours.end,id+' two sidebar tones');
      assert.ok(contrast(colours.header,colours.start)>=3,id+' top bar and sidebar separation');
      if(id==='GTA6')assert.deepEqual([colours.start,colours.end,colours.header],['rgb(114, 36, 109)','rgb(70, 29, 99)','rgb(243, 161, 170)']);
      if(id==='TRON')assert.deepEqual([colours.start,colours.end,colours.header],['rgb(16, 61, 83)','rgb(2, 17, 31)','rgb(139, 233, 245)']);
      assert.ok(contrast(colours.ink,colours.bg)>=4.5,`${id} body contrast`);
      assert.ok(contrast('rgb(255,255,255)',colours.end)>=4.5,`${id} button contrast`);
      assert.ok(contrast('rgb(255,255,255)',colours.navy)>=4.5,`${id} primary contrast`);
      assert.ok(contrast('rgb(255,255,255)',colours.start)>=4.5,`${id} sidebar contrast`);
      assert.ok(contrast('rgb(255,255,255)',colours.blue)>=4.5,`${id} link contrast`);
      assert.ok(contrast(colours.headerText,colours.header)>=4.5,`${id} header contrast`);
      assert.ok(contrast(colours.actionText,colours.action)>=4.5,`${id} action contrast`);
      assert.equal(new Set([colours.date,colours.header,colours.action,colours.bg,colours.accent]).size,5,`${id} five distinct visible colours`);
      assert.ok(contrast(colours.active,colours.accent)>=4.5,id+' active navigation contrast');
      assert.ok(contrast(colours.ink,colours.date)>=4.5,id+' OT date contrast');
      dates.add(colours.date);
      accents.add(colours.accent);
      assert.equal(await page.evaluate(()=>localStorage.getItem('orl_theme_synthetic')),id);
    }
    assert.deepEqual(await page.evaluate(()=>themeWrites),ids);
    assert.equal(dates.size,ids.length,'Each theme has a distinct OT selection colour');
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
