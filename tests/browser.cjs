'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),http=require('node:http');
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||(process.env.CODEX_PRIMARY_RUNTIME_NODE_MODULES?path.join(process.env.CODEX_PRIMARY_RUNTIME_NODE_MODULES,'playwright'):'playwright'));
const csv='Дата;День;Упражнение;Подход;Вес кг;Повторы/секунды/попытки;Единица;Вес тела кг;Сложность;Заметки\r\n2026-11-02;ТЯНИ;Становая тяга сумо;1;80;8;раз;68.5;7;Test\r\n2026-11-09;ТЯНИ;Становая тяга сумо;1;90;6;раз;69;8;Test';
(async()=>{
 const root=path.resolve(__dirname,'..');
 const server=process.env.MOY_PUT_URL?null:http.createServer((req,res)=>{
  const pathname=decodeURIComponent(new URL(req.url,'http://localhost').pathname);
  const file=path.resolve(root,'.'+(pathname.endsWith('/')?pathname+'index.html':pathname));
  if(!file.startsWith(root+path.sep)){res.writeHead(403);res.end();return;}
  fs.readFile(file,(error,data)=>{if(error){res.writeHead(404);res.end();return;}res.setHeader('Content-Type',({'.html':'text/html','.js':'text/javascript','.css':'text/css','.json':'application/json','.webmanifest':'application/manifest+json','.png':'image/png'})[path.extname(file)]||'application/octet-stream');res.end(data);});
 });
 if(server)await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 const base=process.env.MOY_PUT_URL||'http://127.0.0.1:'+server.address().port;
 let browser;
 try{
 browser=await chromium.launch({headless:true,executablePath:process.env.CHROMIUM_PATH||(fs.existsSync('/usr/bin/chromium')?'/usr/bin/chromium':undefined),args:['--no-sandbox']});
 const context=await browser.newContext({viewport:{width:375,height:812},deviceScaleFactor:1,acceptDownloads:true});
 const page=await context.newPage(),errors=[];page.on('pageerror',e=>errors.push(e.message));
 const requests=[];
 page.on('request',req=>requests.push(req.url()));
 await page.goto(base);
 const nav=page.locator('#bottomnav'), modal=page.locator('#modal-root');
 const tab=key=>page.locator(`[data-action="worktab"][data-workout="${key}"]`).click();
 const exButton=id=>page.locator(`[data-action="expand"][data-ex="${id}"]`);
 const navTo=name=>nav.getByRole('button',{name,exact:true}).click();
 const goData=()=>navTo('Данные');
 const setFile=async(name,text)=>page.locator('#backup-import').setInputFiles({name,mimeType:name.endsWith('csv')?'text/csv':'application/json',buffer:Buffer.from(text)});
 async function downloaded(action){
   const promise=page.waitForEvent('download');await action();
   const file=await promise;return fs.promises.readFile(await file.path(),'utf8');
 }
 await nav.getByRole('button',{name:'Статистика',exact:true}).waitFor();
 assert.equal(await nav.getByRole('button').count(),4);
 await tab('pull');
 assert.equal(await page.locator('.statstrong').nth(1).textContent(),'0/18');
 assert.deepEqual(await page.locator('.cardhead').evaluateAll(nodes=>nodes.map(el=>el.dataset.ex)),['bridge','seatedCurl','pullup','supportedRow','inclineCurl','wristCurl']);
 await tab('push');
 assert.equal(await page.locator('.statstrong').nth(1).textContent(),'0/18');
 assert.deepEqual(await page.locator('.cardhead').evaluateAll(nodes=>nodes.map(el=>el.dataset.ex)),['legExtension','singleCalf','smithIncline','incline','seatedLateral','overheadTriceps']);
 await tab('calis');
 assert.equal(await page.locator('.statstrong').nth(1).textContent(),'0/36');
 assert.equal(await page.locator('.cardhead').count(),12);
 assert.deepEqual(await page.locator('.workout-block').allTextContents(),['Навыки и баланс','Отжимания','Пресс и передняя зубчатая']);
 assert.equal(await page.evaluate(()=>localStorage.getItem('moyput_workouts_v1')),null);
 await page.locator('[data-field="session-date"]').fill('2026-12-09');
 await exButton('sidePlank').click();
 await page.locator('[data-field="count"][data-ex="sidePlank"]').first().fill('24');
 await page.locator('[data-action="toggle-set"][data-ex="sidePlank"]').first().click();
 await page.locator('[data-field="count"][data-ex="sidePlank"]').nth(2).fill('22');
 await page.locator('[data-action="toggle-set"][data-ex="sidePlank"]').nth(2).click();
 await page.locator('[data-field="notes"]').fill('Проверка; «баланс»');
 await page.locator('[data-action="finish"]').click();
 const loadDb=()=>page.evaluate(()=>JSON.parse(localStorage.getItem('moyput_workouts_v1')));
 let db=await loadDb();
 assert.equal(Object.keys(db.sessions).length,1);assert.equal(db.sessions['calis__2026-12-09'].program,4);
 assert.deepEqual(db.sessions['calis__2026-12-09'].exercises.sidePlank[0],{weight:'',count:'24',done:true});
 assert.deepEqual(db.sessions['calis__2026-12-09'].exercises.sidePlank[2],{weight:'',count:'22',done:true});
 await exButton('scapPlus').click();
 await page.locator('[data-action="learn"][data-ex="scapPlus"]').click();
 assert.equal(await page.locator('[data-action="guide-expand"]').count(),12);
 assert.equal(await page.locator('[data-action="guide-expand"][data-ex="scapPlus"]').getAttribute('aria-expanded'),'true');
 await page.locator('[data-action="guide-expand"][data-ex="elevatedPike"]').click();
 assert.match(await page.locator('.guidecontent .footnote').textContent(),/3 × 3–6/);
 await goData();
 await setFile('history.csv',csv);
 await modal.getByRole('button',{name:'Объединить записи'}).click();
 const oldJson={app:'moy-put',version:2,workouts:{sessions:{}},life:{weights:{'2026-11-02':69.2},days:{old:'unused'}}};
 await setFile('old.json',JSON.stringify(oldJson));await modal.getByRole('button',{name:'Объединить записи'}).click();
 await page.getByRole('button',{name:'Открыть историю'}).click();
 await page.locator('[data-action="history-detail"][data-key="pull__2026-11-02"]').click();
 assert.match(await modal.innerText(),/Становая тяга сумо/);assert.match(await modal.innerText(),/80 кг/);
 await modal.getByRole('button',{name:'Открыть тренировку'}).click();
 assert.equal(await page.locator('.cardhead').count(),7);assert.equal(await exButton('bridge').count(),0);
 await exButton('sumo').click();
 assert.equal(await page.locator('[data-field="weight"][data-ex="sumo"]').first().inputValue(),'80');
 await goData();
 const json=JSON.parse(await downloaded(()=>page.getByRole('button',{name:'Скачать полную копию'}).click()));
 assert.equal(json.version,4); assert.equal(json.workouts.weights['2026-11-02'],69.2);assert.equal(json.life,undefined);
 const exported=await downloaded(()=>page.getByRole('button',{name:'Выгрузить тренировки в CSV'}).click());
 assert.match(exported,/Боковая планка/);assert.match(exported,/Становая тяга сумо/);
 await setFile('roundtrip.csv',exported);await modal.getByRole('button',{name:'Объединить записи'}).click();
 assert.equal(Object.keys((await loadDb()).sessions).length,3);
 await navTo('Статистика');
 await page.locator('[data-days="0"]').click();
 await page.locator('#workout-metric').selectOption('sumo');
 assert.match(await page.locator('#workout-trend').innerText(),/90/);
 assert.match(await page.locator('#workout-trend .trend-change').innerText(),/\+10 кг.*\+12,5%/);
 assert.match(await page.locator('.gains-list').innerText(),/Становая тяга сумо/);
 await page.getByRole('button',{name:'Вес тела',exact:true}).click();
 await page.locator('[data-stats-form="weight"] [name="date"]').fill('2026-12-08');
 await page.locator('[data-stats-form="weight"] [name="kg"]').fill('70.2');
 await page.getByRole('button',{name:'Записать вес тела'}).click();
 assert.equal((await loadDb()).weights['2026-12-08'],70.2);
 assert.match(await page.locator('#body-weight-trend .trend-change').innerText(),/\+1 кг/);
 await page.getByRole('button',{name:'Замеры',exact:true}).click();
 const entry=page.locator('#measurement-entry');
 async function measure(date,items){
   if(!await entry.evaluate(el=>el.open))await entry.locator('summary').click();
   await entry.locator('[name="date"]').fill(date);
   for(const [id,value] of Object.entries(items))await entry.locator('[name="'+id+'"]').fill(value);
   await entry.getByRole('button',{name:'Сохранить замеры'}).click();
 }
 await measure('2026-11-02',{waist:'80',thigh:'50'});
 await measure('2026-12-08',{waist:'79',thigh:'51.5'});
 await measure('2026-12-08',{waist:'',chest:'98'});
 assert.deepEqual((await loadDb()).measurements['2026-12-08'],{waist:79,thigh:51.5,chest:98});
 await page.locator('#measurement-metric').selectOption('thigh');
 assert.match(await page.locator('#measurement-trend .trend-change').innerText(),/\+1,5 см.*\+3%/);
 await page.locator('#measurement-metric').selectOption('waist');
 assert.match(await page.locator('#measurement-trend .trend-change').innerText(),/-1 см/);
 await page.locator('.custom-period summary').click();
 await page.getByLabel('Начало периода').fill('2026-12-08');
 await page.getByLabel('Конец периода').fill('2026-12-08');
 await page.getByRole('button',{name:'Применить период'}).click();
 assert.equal(await page.locator('#measurement-trend .trend-change').count(),0);
 await page.locator('[data-days="0"]').click();
 for(const width of [320,375,430]){
   await page.setViewportSize({width,height:812});
   for(const name of ['Рабочие веса','Вес тела','Замеры']){
     await page.getByRole('button',{name,exact:true}).click();
     assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),name+' overflow at '+width);
   }
   await navTo('Тренировки');await tab('calis');await exButton('elevatedPike').click();
   assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'workout overflow at '+width);
   await navTo('Статистика');
 }
 // Restore the downloaded file on an independent device with empty local storage.
 await goData();
 const transfer=await downloaded(()=>page.getByRole('button',{name:'Скачать полную копию'}).click());
 const phone=await browser.newContext({viewport:{width:375,height:812},isMobile:true,hasTouch:true});
 try{
   const mobile=await phone.newPage();await mobile.goto(base);
   await mobile.locator('#bottomnav').getByRole('button',{name:'Данные',exact:true}).click();
   const importFile=mobile.locator('#backup-import');
   await importFile.setInputFiles({name:'MOY_PUT.json',mimeType:'application/json',buffer:Buffer.from(transfer)});
   await mobile.getByRole('button',{name:'Объединить записи'}).click();
   const restored=await mobile.evaluate(()=>JSON.parse(localStorage.getItem('moyput_workouts_v1')));
   assert.deepEqual(restored,JSON.parse(transfer).workouts);
   await mobile.locator('[data-screen="analytics"]').click();
   await mobile.locator('[data-days="0"]').click();await mobile.getByRole('button',{name:'Замеры',exact:true}).click();
   await mobile.locator('#measurement-metric').selectOption('thigh');
   assert.match(await mobile.locator('#measurement-trend .trend-change').innerText(),/\+1,5 см/);
 }finally{await phone.close();}
 await page.evaluate(()=>navigator.serviceWorker.ready.then(()=>true));
 await page.waitForFunction(()=>Boolean(navigator.serviceWorker.controller));
 await context.setOffline(true);await page.reload();await tab('calis');
 await page.locator('[data-field="session-date"]').fill('2026-12-09');
 await exButton('sidePlank').click();assert.equal(await page.locator('[data-field="count"][data-ex="sidePlank"]').first().inputValue(),'24');
 assert.equal(await page.locator('[data-field="count"][data-ex="sidePlank"]').nth(2).inputValue(),'22');
 await navTo('Статистика');await page.locator('[data-days="0"]').click();
 await page.getByRole('button',{name:'Замеры',exact:true}).click();
 await measure('2026-12-08',{calf:'36.5'});
 assert.equal((await loadDb()).measurements['2026-12-08'].calf,36.5);
 assert.equal(requests.some(url=>/\/foods\/|food-provider|openfoodfacts/.test(url)),false);
 assert.deepEqual(errors,[]);
 console.log('PASS: workouts, load gains, body weight, measurements, date filtering, offline entries and transfer to an independent mobile browser.');
 }finally{await browser?.close();if(server)await new Promise(resolve=>server.close(resolve));}
})().catch(error=>{console.error(error);process.exitCode=1;});
