const {test}=require('node:test');
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const C=require('../tracker-core.js');
function app(raw=JSON.stringify({sessions:{}})){
 const storage=new Map([[C.WORKOUT_KEY,raw]]),bodyEvents={},windowEvents={},elements={};
 const document={body:{addEventListener:(n,f)=>(bodyEvents[n]??=[]).push(f)},addEventListener(){},getElementById:id=>elements[id]??={innerHTML:'',textContent:'',classList:{add(){},remove(){}}},querySelector:()=>null};
 const ctx={console,Intl,Date,JSON,Math,String,Number,Object,Array,RegExp,Error,FormData:class{constructor(form){this.v=form.fields}get(k){return this.v[k]}},document,localStorage:{getItem:k=>storage.get(k)??null,setItem:(k,v)=>storage.set(k,v),removeItem:k=>storage.delete(k)},navigator:{},location:{protocol:'http:',hostname:'localhost'},setTimeout(){},clearTimeout(){},setInterval(){},TrackerCore:C};
 ctx.window=ctx;ctx.addEventListener=(n,f)=>(windowEvents[n]??=[]).push(f);ctx.scrollTo=()=>{};vm.createContext(ctx);
 for(const file of ['data.js','stats-ui.js','app.js'])vm.runInContext(fs.readFileSync(path.join(__dirname,'..',file),'utf8'),ctx);
 return {storage,event:key=>(windowEvents.storage||[]).forEach(f=>f({key})),edit:()=>bodyEvents.input.forEach(f=>f({target:{matches:()=>true,dataset:{field:'bodyWeight'},value:'69'}}))};
}
for(const notify of [true,false])test('stale workout tab cannot overwrite another tab import'+(notify?' after event':' before event delivery'),()=>{
 const a=app();const imported=JSON.stringify({sessions:{'pull__2026-11-02':{day:'pull',date:'2026-11-02',bodyWeight:'68',notes:'',rpe:'7',completedAt:null,exercises:{sumo:[{weight:'80',count:'8',done:true}]}}}});
 a.storage.set(C.WORKOUT_KEY,imported);if(notify)a.event(C.WORKOUT_KEY);a.edit();assert.equal(a.storage.get(C.WORKOUT_KEY),imported);
});
test('unreadable original workout storage is preserved when editing',()=>{const a=app('{broken');a.edit();assert.equal(a.storage.get(C.WORKOUT_KEY),'{broken');});
