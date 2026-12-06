(function(root,factory){const api=factory();if(typeof module==='object'&&module.exports)module.exports=api;else root.TrackerCore=api;})(globalThis,function(){
'use strict';

const WORKOUT_KEY='moyput_workouts_v1';
const MEASUREMENTS=Object.freeze({
 shoulders:'Плечевой пояс', chest:'Грудь', waist:'Талия', hips:'Таз (ягодицы)',
 upperArm:'Рука (бицепс)', forearm:'Предплечье', thigh:'Бедро', calf:'Голень'
});

const copy=v=>JSON.parse(JSON.stringify(v));
const object=v=>!!v&&typeof v==='object'&&!Array.isArray(v);
function number(v){if(v===null||v===undefined||String(v).trim()==='')return null;const s=String(v).trim().replace(',','.');return /^[-+]?\d*(\.\d+)?$/.test(s)&&Number.isFinite(Number(s))?Number(s):null;}
function positive(v,label='Значение',zero=false){const n=number(v);if(n===null||(zero?n<0:n<=0))throw Error(label+': укажи корректное '+(zero?'неотрицательное':'положительное')+' число');return n;}
function dateValid(s){if(typeof s!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(s))return false;const d=new Date(s+'T12:00:00Z');return !isNaN(d)&&d.toISOString().slice(0,10)===s;}
function checkRange(start,end){
 if(!dateValid(start)||!dateValid(end)||start>end)throw Error('Проверь начало и конец периода');
 if((Date.parse(end)-Date.parse(start))/86400000>=36600)throw Error('Слишком длинный период');
}
function dates(start,end){checkRange(start,end);const out=[];const endMs=Date.parse(end);for(let ms=Date.parse(start);ms<=endMs;ms+=86400000)out.push(new Date(ms).toISOString().slice(0,10));return out;}

function csvRows(text){
 const rows=[];let row=[],cell='',quoted=false,closed=false;const s=text.replace(/^\ufeff/,'');
 for(let i=0;i<s.length;i++){const c=s[i];if(quoted){if(c==='"'){if(s[i+1]==='"'){cell+='"';i++;}else{quoted=false;closed=true;}}else cell+=c;continue;}
 if(c==='"'){if(cell||closed)throw Error('Некорректные кавычки в CSV');quoted=true;}
 else if(c===';'){row.push(cell);cell='';closed=false;}
 else if(c==='\n'||c==='\r'){if(c==='\r'&&s[i+1]==='\n')i++;row.push(cell);if(row.some(v=>v!==''))rows.push(row);row=[];cell='';closed=false;}
 else{if(closed)throw Error('Некорректный CSV после кавычек');cell+=c;}}
 if(quoted)throw Error('Незакрытые кавычки в CSV');row.push(cell);if(row.some(v=>v!==''))rows.push(row);return rows;
}

function catalogue(day, program = 1) {
 const primary = day.programs[program];
 return primary.concat(...Object.values(day.programs).filter(entries => entries !== primary));
}
function sessionExercises(workouts, session) {
 const day = workouts[session.day];
 const primary = day.programs[session.program ?? 1];
 const ids = new Set(primary.map(ex => ex.id));
 const extra = catalogue(day, session.program).filter(ex => {
   if (ids.has(ex.id) || !Object.hasOwn(session.exercises, ex.id)) return false;
   ids.add(ex.id);
   return true;
 });
 return [...primary, ...extra];
}
function validateWeights(weights = {}) {
 if (!object(weights)) throw Error('Некорректная история веса тела');
 const out = {};
 for (const [date, kg] of Object.entries(weights)) {
   if (!dateValid(date)) throw Error('Некорректная дата веса');
   out[date] = positive(kg, 'Вес тела');
 }
 return out;
}

function measurementValues(values) {
 if (!object(values) || !Object.keys(values).length) throw Error('Укажи хотя бы один обхват в сантиметрах');
 const out = {};
 for (const [id, value] of Object.entries(values)) {
   if (!Object.hasOwn(MEASUREMENTS,id)) throw Error('Неизвестный вид замера');
   if (typeof value !== 'number' && typeof value !== 'string') throw Error('Некорректное значение замера');
   out[id] = positive(value,MEASUREMENTS[id]);
 }
 return out;
}
function validateMeasurements(records = {}) {
 if (!object(records)) throw Error('Некорректная история замеров');
 const out = {};
 for (const [date,values] of Object.entries(records)) {
   if (!dateValid(date)) throw Error('Проверь дату замера');
   out[date] = measurementValues(values);
 }
 return out;
}

function parseWorkoutCSV(text,workouts){
 const rows=csvRows(text);const expected=['Дата','День','Упражнение','Подход','Вес кг','Повторы/секунды/попытки','Единица','Вес тела кг','Сложность','Заметки'];
 const hasVersion=rows[0]?.length===11&&rows[0][10]==='Версия программы';
 if(!rows.length||(!hasVersion&&rows[0].length!==10)||!expected.every((h,i)=>rows[0][i]===h))throw Error('Нужен CSV истории из приложения «Мой путь»');
 const sessions={};const occupied=new Set();
 rows.slice(1).forEach((r,idx)=>{if(r.length!==rows[0].length)throw Error('Строка '+(idx+2)+': неверное число колонок');
 const [date,dayName,name,set,weight,count,unit,bodyWeight,rpe,notes]=r;
 if(!dateValid(date))throw Error('Строка '+(idx+2)+': неверная дата');
 const day=Object.keys(workouts).find(k=>workouts[k].title===dayName);const version=hasVersion?Number(r[10]):1;
 if(day && !Object.hasOwn(workouts[day].programs,version))throw Error('Неизвестная версия программы');
 const ex=day&&catalogue(workouts[day],version).find(e=>e.name===name);
 if(!ex)throw Error('Неизвестное упражнение: '+name);if(unit!==ex.unit)throw Error('Единица упражнения не совпадает: '+name);
 const setIndex=positive(set,'Номер подхода')-1;if(!Number.isInteger(setIndex)||setIndex>99)throw Error('Некорректный номер подхода');
 const n=positive(count,'Повторы/секунды');if(!Number.isInteger(n))throw Error('Количество должно быть целым');
 const w=weight===''?'':String(positive(weight,'Вес',true));const bw=bodyWeight===''?'':String(positive(bodyWeight,'Вес тела'));
 const rp=rpe===''?'':String(positive(rpe,'Сложность'));if(rp!==''&&Number(rp)>10)throw Error('Сложность должна быть от 1 до 10');
 const key=day+'__'+date,slot=key+'/'+ex.id+'/'+setIndex;if(occupied.has(slot))throw Error('Повтор подхода в CSV: '+name);occupied.add(slot);
 if(!sessions[key])sessions[key]={day,date,program:version,bodyWeight:bw,notes,rpe:rp,exercises:{},completedAt:null,importedFrom:'csv'};
 const s=sessions[key];if(s.program!==version||s.bodyWeight!==bw||s.notes!==notes||s.rpe!==rp)throw Error('В CSV различаются данные одной тренировки: '+date);
 const sets=s.exercises[ex.id]??=[];while(sets.length<=setIndex)sets.push({weight:'',count:'',done:false});sets[setIndex]={weight:w,count:String(n),done:true};
 });
 if(rows.length===1)throw Error('CSV не содержит подходов');return {sessions,rows:rows.length-1};
}

function rejectKeys(v){if(!v||typeof v!=='object')return;for(const [k,val] of Object.entries(v)){if(['__proto__','prototype','constructor'].includes(k))throw Error('Недопустимый ключ в файле');rejectKeys(val);}}
function validateWorkouts(db,workouts){
 rejectKeys(db);
 if(!object(db)||!object(db.sessions))throw Error('Некорректная история тренировок');
 const out={sessions:{},weights:validateWeights(db.weights),measurements:validateMeasurements(db.measurements)};
 for(const [key,s] of Object.entries(db.sessions)){
 if(!object(s)||!Object.hasOwn(workouts,s.day)||!dateValid(s.date)||key!==s.day+'__'+s.date||!object(s.exercises))throw Error('Некорректная запись тренировки');
 if(s.program!==undefined&&(!Number.isInteger(s.program)||!Object.hasOwn(workouts[s.day].programs,s.program)))throw Error('Неизвестная версия программы');
 const dst=copy(s);dst.bodyWeight=s.bodyWeight==null?'':String(s.bodyWeight);dst.rpe=s.rpe==null?'':String(s.rpe);dst.notes=typeof s.notes==='string'?s.notes:'';
 if(dst.bodyWeight!=='')positive(dst.bodyWeight,'Вес тела');if(dst.rpe!==''){const r=positive(dst.rpe,'Сложность');if(r>10)throw Error('Некорректная сложность');}
 if(s.completedAt!=null&&(typeof s.completedAt!=='string'||isNaN(Date.parse(s.completedAt))))throw Error('Некорректная дата завершения');
 dst.completedAt=s.completedAt||null;
 for(const [eid,sets] of Object.entries(s.exercises)){if(!catalogue(workouts[s.day],s.program).some(e=>e.id===eid)||!Array.isArray(sets)||sets.length>100)throw Error('Неизвестное упражнение или подходы');
 for(const st of sets){if(!object(st)||typeof st.done!=='boolean')throw Error('Некорректный подход');if(st.weight!=null&&st.weight!=='')positive(st.weight,'Вес',true);if(st.count!=null&&st.count!=='')positive(st.count,'Количество',true);if(st.done)positive(st.count,'Выполненный подход');}}
 out.sessions[key]=dst;
 }return out;
}

function parseBackup(text, workouts) {
 let data;
 try { data = JSON.parse(text); } catch { throw Error('Не удалось прочитать JSON'); }
 if (!object(data)) throw Error('Некорректная резервная копия');
 let source;
 if (data.app === 'moy-put-workout' && (data.version === undefined || data.version === 1)) {
   source = { sessions: data.sessions };
 } else if (data.app === 'moy-put' && data.version === 2) {
   source = { sessions: data.workouts?.sessions, weights: data.life?.weights };
 } else if (data.app === 'moy-put' && [3,4].includes(data.version)) {
   source = data.workouts;
 } else {
   throw Error('Файл не является резервной копией «Моего пути»');
 }
 return { workouts: validateWorkouts(source, workouts), format: 'JSON v' + (data.version || 1) };
}

function mergeWorkouts(existing,incoming){
 const db=copy(existing),info={db,addedSessions:0,addedSets:0,addedMeasurements:0,conflicts:0};
 db.weights = {...(incoming.weights || {}), ...(db.weights || {})};
 db.measurements ??= {};
 for (const [date,values] of Object.entries(incoming.measurements || {})) {
   const day = db.measurements[date] ??= {};
   for (const [id,value] of Object.entries(values)) {
     if (Object.hasOwn(day,id)) continue;
     day[id] = value;
     info.addedMeasurements++;
   }
 }
 for(const [key,s] of Object.entries(incoming.sessions)){
 if(!db.sessions[key]){db.sessions[key]=copy(s);info.addedSessions++;info.addedSets+=Object.values(s.exercises).flat().filter(x=>x.done).length;continue;}
 const dst=db.sessions[key];dst.exercises??={};
 for(const f of ['bodyWeight','notes','rpe','completedAt','importedFrom'])if((dst[f]===undefined||dst[f]===null||dst[f]==='')&&s[f]!==undefined)dst[f]=copy(s[f]);
 for(const [eid,sets] of Object.entries(s.exercises)){dst.exercises[eid]??=[];sets.forEach((st,i)=>{const old=dst.exercises[eid][i];if(!old||(!old.done&&st.done)){while(dst.exercises[eid].length<=i)dst.exercises[eid].push({weight:'',count:'',done:false});dst.exercises[eid][i]=copy(st);if(st.done)info.addedSets++;}else if(old.done&&st.done&&(number(old.weight)!==number(st.weight)||number(old.count)!==number(st.count)))info.conflicts++;});}
 }return info;
}


function withChange(points){const valid=points.filter(p=>p.value!==null&&Number.isFinite(p.value));const first=valid[0],last=valid.at(-1);return {points,first:first?.value??null,last:last?.value??null,change:valid.length>1?last.value-first.value:null,percent:valid.length>1&&first.value>0?(last.value-first.value)/first.value*100:null};}
function workoutSeries(sessions,eid,start,end,load=true){
 checkRange(start,end);const points=Object.values(sessions).filter(s=>s.date>=start&&s.date<=end).sort((a,b)=>a.date.localeCompare(b.date)).flatMap(s=>{
 const sets=(s.exercises?.[eid]||[]).filter(v=>v.done&&number(v.count)>0&&number(load?v.weight:v.count)!==null&&number(load?v.weight:v.count)>=0);
 if(!sets.length)return [];const best=sets.reduce((a,b)=>{
   const delta=number(load?b.weight:b.count)-number(load?a.weight:a.count);
   return delta>0 || (delta===0 && number(b.count)>number(a.count)) ? b : a;
 });
 return [{date:s.date,value:number(load?best.weight:best.count),count:number(best.count),sets:sets.length}];});return withChange(points);
}
function datedSeries(values,start,end) {
 checkRange(start,end);
 const points=Object.keys(values).filter(d=>d>=start&&d<=end).sort().map(date=>({date,value:values[date]}));
 return withChange(points);
}
function weightSeries(workouts,start,end){
 const map={};
 for(const s of Object.values(workouts.sessions||{})){
   const n=number(s.bodyWeight);
   if(n>0&&dateValid(s.date))map[s.date]=n;
 }
 for(const [date,n] of Object.entries(workouts.weights||{}))if(number(n)>0)map[date]=number(n);
 return datedSeries(map,start,end);
}
function measurementSeries(records,id,start,end) {
 if (!Object.hasOwn(MEASUREMENTS,id)) throw Error('Неизвестный вид замера');
 const values={};
 for(const [date,day] of Object.entries(records))if(Object.hasOwn(day,id))values[date]=day[id];
 return datedSeries(values,start,end);
}

return {WORKOUT_KEY,MEASUREMENTS,number,positive,dateValid,checkRange,dates,sessionExercises,validateWeights,measurementValues,parseWorkoutCSV,parseBackup,validateWorkouts,mergeWorkouts,workoutSeries,weightSeries,measurementSeries};
});
