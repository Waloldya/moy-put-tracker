'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),http=require('node:http');
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||(process.env.CODEX_PRIMARY_RUNTIME_NODE_MODULES?path.join(process.env.CODEX_PRIMARY_RUNTIME_NODE_MODULES,'playwright'):'playwright'));
// Minimal v2 shell with the old cache-first navigation and catalogue assets.
const oldWorker=`const CACHE='moy-put-workout-v2.0.1';self.addEventListener('install',e=>e.waitUntil(caches.open(CACHE).then(c=>c.addAll(['./','./index.html','./app.js?v=2.0.1','./foods/index.json'])).then(()=>self.skipWaiting())));self.addEventListener('activate',e=>e.waitUntil(self.clients.claim()));self.addEventListener('fetch',e=>{if(e.request.method!=='GET')return;e.respondWith(caches.match(e.request).then(hit=>hit||fetch(e.request)))});`;
const oldHTML=`<!doctype html><html lang="ru"><head><meta charset="utf-8"></head><body><main id="app"></main><script src="./app.js?v=2.0.1"></script><script>navigator.serviceWorker.register('./sw.js')</script></body></html>`;
const oldApp=`document.getElementById('app').innerHTML='<button>Питание</button>';`;
(async()=>{
 let serveLegacy=true,serveOldWorker=true,browser;
 const root=path.resolve(__dirname,'..'),server=http.createServer((req,res)=>{
  const pathname=new URL(req.url,'http://localhost').pathname;
  const name=pathname.endsWith('/')?'index.html':pathname.slice(1);
  const file=path.resolve(root,name);if(!file.startsWith(root+path.sep)){res.writeHead(403);res.end();return;}
  res.setHeader('Cache-Control','no-store');res.setHeader('Content-Type',({'.html':'text/html','.js':'text/javascript','.css':'text/css','.json':'application/json','.webmanifest':'application/manifest+json','.png':'image/png'})[path.extname(name)]||'text/plain');
  if(name==='sw.js'&&serveOldWorker){res.end(oldWorker);return;}
  if(serveLegacy&&name==='foods/index.json'){res.end('{}');return;}
  if(serveLegacy&&['index.html','app.js'].includes(name)){res.end(name==='index.html'?oldHTML:oldApp);return;}
  fs.readFile(file,(err,data)=>{if(err){res.writeHead(404);res.end();return;}res.end(data);});
 });
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));const base='http://127.0.0.1:'+server.address().port+'/';
 try{
  browser=await chromium.launch({headless:true,executablePath:process.env.CHROMIUM_PATH||(fs.existsSync('/usr/bin/chromium')?'/usr/bin/chromium':undefined),args:['--no-sandbox']});const context=await browser.newContext({viewport:{width:375,height:812}}),page=await context.newPage();
  await page.goto(base);await page.evaluate(()=>navigator.serviceWorker.ready.then(()=>true));await page.reload();
  await page.getByRole('button',{name:'Питание'}).waitFor();
  assert.ok(await page.evaluate(async()=>Boolean(await caches.match('./foods/index.json'))));
  const workout={sessions:{'pull__2026-11-02':{day:'pull',date:'2026-11-02',bodyWeight:'',notes:'Preserve this session',rpe:'',exercises:{sumo:[{weight:'80',count:'8',done:true}]},completedAt:null}}};
  const future=new Date();
  future.setDate(future.getDate()+3);
  const draftDate=future.toISOString().slice(0,10);
  const previousSession={day:'calis',date:'2026-11-18',program:3,bodyWeight:'',notes:'',rpe:'',exercises:{elevatedPike:[{weight:'',count:'4',done:true}]},completedAt:'2026-11-18T07:00:00Z'};
  workout.sessions['calis__2026-11-18']=previousSession;
  workout.sessions['calis__'+draftDate]={...previousSession,date:draftDate,completedAt:null};
  const raw={version:2,weights:{'2026-11-02':68.5},days:{old:'local-only'}};
  await page.evaluate(({workout,raw})=>{localStorage.setItem('moyput_workouts_v1',JSON.stringify(workout));localStorage.setItem('moyput_life_v2',JSON.stringify(raw));},{workout,raw});
  serveLegacy=false;
  await page.goto(base+'index.html?update=3.1.0');
  await page.locator('#bottomnav').getByRole('button',{name:'Статистика'}).waitFor();
  assert.equal(await page.locator('#bottomnav').getByRole('button',{name:'Питание'}).count(),0);
  assert.deepEqual(await page.evaluate(()=>JSON.parse(localStorage.getItem('moyput_workouts_v1'))),workout);
  await page.locator('[data-screen="analytics"]').click();
  await page.locator('[data-days="0"]').click();
  await page.getByRole('button',{name:'Вес тела',exact:true}).click();
  assert.match(await page.locator('main').innerText(),/68,5/);
  // A workout edit persists the independent weights without touching the old store.
  await page.locator('[data-screen="home"]').click();await page.locator('[data-workout="calis"]').click();
  for (const [date,expected] of [['2026-11-18',1],[draftDate,3]]) {
    await page.locator('[data-field="session-date"]').fill(date);
    await page.locator('[data-action="expand"][data-ex="elevatedPike"]').click();
    const counts=page.locator('[data-field="count"][data-ex="elevatedPike"]');
    assert.equal(await counts.count(),expected);
    assert.equal(await counts.first().inputValue(),'4');
  }
  await page.locator('[data-workout="pull"]').click();
  await page.locator('[data-field="session-date"]').fill('2026-12-07');await page.locator('[data-field="notes"]').fill('New session');
  const db=await page.evaluate(()=>JSON.parse(localStorage.getItem('moyput_workouts_v1')));
  assert.equal(db.weights['2026-11-02'],68.5);assert.equal(db.sessions['pull__2026-11-02'].exercises.sumo[0].weight,'80');
  assert.equal(db.sessions['pull__2026-12-07'].program,4);
  assert.deepEqual(db.sessions['calis__2026-11-18'],previousSession);
  assert.equal(db.sessions['calis__'+draftDate].program,4);
  assert.deepEqual(await page.evaluate(()=>JSON.parse(localStorage.getItem('moyput_life_v2'))),raw);
  serveOldWorker=false;
  await page.evaluate(async()=>{
    const changed=new Promise((resolve,reject)=>{navigator.serviceWorker.addEventListener('controllerchange',resolve,{once:true});setTimeout(()=>reject(Error('Worker did not update')),30000);});
    const registration=await navigator.serviceWorker.getRegistration();await registration.update();await changed;
  });
  await page.waitForFunction(()=>navigator.serviceWorker.controller?.state === 'activated');
  assert.equal(await page.evaluate(async()=>Boolean(await caches.match('./foods/index.json'))),false);
  assert.deepEqual(await page.evaluate(()=>caches.keys()),['moy-put-workout-v3.1.0']);
  await context.setOffline(true);await page.goto(base);await page.locator('[data-workout="calis"]').click();
  assert.equal(await page.locator('.cardhead').count(),12);
  console.log('PASS: an installed legacy worker updates, retains both workout generations and weigh-ins, and reopens offline.');
 }finally{await browser?.close();await new Promise(resolve=>server.close(resolve));}
})().catch(e=>{console.error(e);process.exitCode=1;});
