'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const C=fs.existsSync(require('node:path').join(__dirname,'../tracker-core.js'))?require('../tracker-core.js'):{};
const workouts=vm.runInNewContext(fs.readFileSync(require('node:path').join(__dirname,'../data.js'),'utf8')+';workouts');
const header='Дата;День;Упражнение;Подход;Вес кг;Повторы/секунды/попытки;Единица;Вес тела кг;Сложность;Заметки';
const csv=header+'\r\n2026-11-02;ТЯНИ;Становая тяга сумо;1;80;8;раз;68,5;7;"Первая; строка\nи вторая ""строка"""\r\n2026-11-02;ТЯНИ;Становая тяга сумо;2;80;8;раз;68,5;7;"Первая; строка\nи вторая ""строка"""';
test('legacy CSV preserves BOM, quoted semicolons, line breaks, decimal commas and original sets',()=>{
 const r=C.parseWorkoutCSV('\ufeff'+csv,workouts);assert.equal(r.rows,2);assert.equal(Object.keys(r.sessions).length,1);
 const s=r.sessions['pull__2026-11-02'];assert.equal(s.bodyWeight,'68.5');assert.equal(s.notes,'Первая; строка\nи вторая "строка"');
 assert.equal(s.exercises.sumo[0].weight,'80');assert.equal(s.exercises.sumo[1].count,'8');assert.equal(s.exercises.sumo[0].done,true);
 assert.equal(s.completedAt,null);assert.equal(s.importedFrom,'csv');
});
test('malformed CSV, unknown exercise, duplicate set and impossible dates fail before import',()=>{
 for(const bad of [csv.replace('2026-11-02','2026-02-30'),csv.replace('Становая тяга сумо','Unknown'),csv.replace(';80;8;',';-80;8;'),csv.replace(';2;80;',';1;80;'),csv+'\n"unclosed'])assert.throws(()=>C.parseWorkoutCSV(bad,workouts));
});
test('import merges missing sets without overwriting completed sets and is idempotent',()=>{
 const incoming=C.parseWorkoutCSV(csv,workouts).sessions;
 const old={sessions:{'pull__2026-11-02':{day:'pull',date:'2026-11-02',notes:'Existing',bodyWeight:'70',exercises:{sumo:[{weight:'85',count:'6',done:true} ]},completedAt:null}}};
 const r=C.mergeWorkouts(old,{sessions:incoming});
 assert.equal(r.db.sessions['pull__2026-11-02'].exercises.sumo[0].weight,'85');
 assert.equal(r.db.sessions['pull__2026-11-02'].exercises.sumo[1].weight,'80');
 assert.equal(r.db.sessions['pull__2026-11-02'].notes,'Existing');assert.equal(r.conflicts,1);
 const twice=C.mergeWorkouts(r.db,{sessions:incoming});assert.deepEqual(twice.db,r.db);assert.equal(twice.addedSets,0);
 assert.equal(old.sessions['pull__2026-11-02'].exercises.sumo.length,1);
});
test('JSON v1 valid schema is accepted; hostile keys and malformed records are rejected',()=>{
 const sessions=C.parseWorkoutCSV(csv,workouts).sessions;
 assert.equal(Object.keys(C.parseBackup(JSON.stringify({app:'moy-put-workout',version:1,sessions}),workouts).workouts.sessions).length,1);
 assert.throws(()=>C.parseBackup('{"app":"moy-put-workout","sessions":{"__proto__":{}}}',workouts));
 assert.throws(()=>C.parseBackup(JSON.stringify({app:'moy-put-workout',sessions:{x:{day:'pull',date:'2026-11-02',exercises:{sumo:[{weight:'bad',count:'8',done:true}]}}}}),workouts));
});
test('workout series filters dates and uses done sets; zero baseline never yields infinity',()=>{
 const sessions={a:{date:'2026-11-01',exercises:{sumo:[{weight:'80',count:'8',done:true},{weight:'100',count:'1',done:false}]}},b:{date:'2026-11-08',exercises:{sumo:[{weight:'90',count:'6',done:true}]}},c:{date:'2026-11-15',exercises:{sumo:[{weight:'95',count:'6',done:true}]}}};
 const r=C.workoutSeries(sessions,'sumo','2026-11-01','2026-11-08',true);assert.equal(r.points.length,2);assert.equal(r.change,10);assert.equal(r.percent,12.5);assert.equal(r.points[1].count,6);
 sessions.a.exercises.sumo[0].weight='0';assert.equal(C.workoutSeries(sessions,'sumo','2026-11-01','2026-11-08',true).percent,null);
});
test('both versions of the program can coexist on the same date',()=>{
 const s={day:'pull',date:'2026-12-07',program:3,exercises:{sumo:[{weight:'80',count:'8',done:true}]}};
 const ids=C.sessionExercises(workouts,s).map(ex=>ex.id);
 assert.ok(ids.includes('sumo')); assert.ok(ids.includes('bridge'));
 assert.equal(new Set(ids).size,ids.length);
 assert.doesNotThrow(()=>C.validateWorkouts({sessions:{'pull__2026-12-07':s}},workouts));
});
test('all 24 exercises use three sets in the new plan and keep their original doses in v3 history',()=>{
 const oldTotals={pull:16,calis:24,push:15};
 for (const [day,total] of Object.entries({pull:18,calis:36,push:18})) {
   const session={day,program:4,exercises:{}};
   const current=C.sessionExercises(workouts,session);
   const previous=C.sessionExercises(workouts,{...session,program:3});
   assert.equal(current.length,total/3);
   assert.ok(current.every(ex=>ex.sets===3));
   assert.equal(previous.reduce((sum,ex)=>sum+ex.sets,0),oldTotals[day]);
   assert.deepEqual(current.map(({id,range,unit})=>[id,range,unit]),previous.map(({id,range,unit})=>[id,range,unit]));
 }
});
test('new CSV carries the revision even for exercises common to both programs',()=>{
 const r=C.parseWorkoutCSV(header+';Версия программы\n2026-12-07;ТЯНИ;Подтягивания с отягощением;1;10;6;раз;;;;3',workouts);
 assert.equal(r.sessions['pull__2026-12-07'].program,3);
 assert.throws(()=>C.parseWorkoutCSV(header+';Версия программы\n2026-12-07;ТЯНИ;Подтягивания с отягощением;1;10;6;раз;;;;0',workouts));
});
test('v2 copies only workout history and daily weigh-ins; v3 can round-trip',()=>{
 const sessions=C.parseWorkoutCSV(csv,workouts).sessions;
 const legacy={app:'moy-put',version:2,workouts:{sessions},life:{weights:{'2026-11-02':'69,2'},days:{x:'private'}}};
 const db=C.parseBackup(JSON.stringify(legacy),workouts).workouts;
 assert.deepEqual(db.weights,{'2026-11-02':69.2}); assert.deepEqual(db.measurements,{});
 assert.deepEqual(C.parseBackup(JSON.stringify({app:'moy-put',version:3,workouts:db}),workouts).workouts,db);
 const existing={sessions:{},weights:{'2026-11-02':70}};
 assert.equal(C.mergeWorkouts(existing,db).db.weights['2026-11-02'],70);
});
test('daily weigh-ins override session body weights for the same date',()=>{
 const db={sessions:{a:{date:'2026-11-01',bodyWeight:'68.5'},b:{date:'2026-11-02',bodyWeight:'69'}},weights:{'2026-11-01':69.2}};
 assert.deepEqual(C.weightSeries(db,'2026-11-01','2026-11-02').points.map(p=>p.value),[69.2,69]);
});
test('body measurements track each site independently in date order and only compare recorded values',()=>{
 const values={'2026-11-09':{waist:79,thigh:51.5},'2026-11-05':{chest:97},'2026-11-02':{thigh:50,waist:80}};
 const thigh=C.measurementSeries(values,'thigh','2026-11-01','2026-11-10');
 assert.deepEqual(thigh.points.map(p=>p.value),[50,51.5]);assert.equal(thigh.change,1.5);assert.equal(thigh.percent,3);
 assert.equal(C.measurementSeries(values,'waist','2026-11-01','2026-11-10').change,-1);
 assert.equal(C.measurementSeries(values,'waist','2026-11-05','2026-11-10').change,null);
 assert.deepEqual(C.measurementSeries(values,'calf','2026-11-01','2026-11-10').points,[]);
 assert.throws(()=>C.measurementSeries(values,'waist','2026-11-12','2026-11-10'));
});
test('v4 backups preserve partial measurements and reimport without overwriting existing values',()=>{
 const existing={sessions:{},weights:{'2026-11-02':68},measurements:{'2026-11-02':{waist:81}}};
 const imported={sessions:{},weights:{'2026-11-02':69},measurements:{'2026-11-02':{waist:80,thigh:'50,5'},'2026-11-09':{thigh:51}}};
 const parsed=C.parseBackup(JSON.stringify({app:'moy-put',version:4,workouts:imported}),workouts).workouts;
 const merged=C.mergeWorkouts(existing,parsed);
 assert.equal(merged.addedMeasurements,2);
 assert.deepEqual(merged.db.measurements,{'2026-11-02':{waist:81,thigh:50.5},'2026-11-09':{thigh:51}});
 assert.deepEqual(merged.db.weights,existing.weights);
 const again=C.mergeWorkouts(merged.db,parsed);
 assert.equal(again.addedMeasurements,0);assert.deepEqual(again.db,merged.db);
 assert.deepEqual(existing.measurements,{'2026-11-02':{waist:81}});
 for(const measurements of [[],{'2026-02-31':{waist:70}},{'2026-11-02':{}},{'2026-11-02':{waist:-1}},{'2026-11-02':{waist:'NaN'}},{'2026-11-02':{other:1}}]){
   assert.throws(()=>C.validateWorkouts({sessions:{},measurements},workouts));
 }
});
