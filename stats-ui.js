(function statsModule(){
'use strict';
const C = TrackerCore;
const fmt = (n, digits = 1) => n == null ? '—' : new Intl.NumberFormat('ru-RU', {maximumFractionDigits: digits}).format(n);
const dateOffset = (date, days) => {
  const d = new Date(date + 'T12:00:00Z');
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
};
const SECTIONS = {training:'Рабочие веса', weight:'Вес тела'};
let api, start, end, weightDate, measureDate, pendingImport = null;
let section = 'training', exercise = '', metric = '', preset = 30;
const dateLabel = value => value.slice(8) + '.' + value.slice(5, 7);
const fullDate = value => dateLabel(value) + '.' + value.slice(0,4);
const signed = (n, digits = 2) => (n > 0 ? '+' : '') + fmt(n, digits);


function init(bridge) {
  api = bridge;
  end = weightDate = measureDate = api.today();
  start = dateOffset(end,-29);
  document.body.addEventListener('change', event => {
    const input=event.target;
    if (input.id==='workout-metric' || input.id==='measurement-metric') {
      if(input.id==='workout-metric') exercise=input.value;
      else metric=input.value;
      api.render();
      document.getElementById(input.id)?.focus({preventScroll:true});
    } else if (input.matches('[data-record-date]') && C.dateValid(input.value)) {
      changeRecordDate(input.form,input.value);
    } else if (input.id==='backup-import' && input.files?.length) {
      previewImport(input.files[0]);
      input.value='';
    }
  });
  document.body.addEventListener('submit', event => {
    const form=event.target.closest('[data-stats-form]');
    if (!form) return;
    event.preventDefault();
    const fields=new FormData(form);
    try {
      if (form.dataset.statsForm==='range') {
        const a=fields.get('start'), b=fields.get('end');
        C.checkRange(a,b);
        start=a; end=b; preset=null;
      } else if (!saveRecord(form.dataset.statsForm,fields)) {
        return;
      }
      api.render();
    } catch (error) { api.toast(error.message); }
  });
  document.body.addEventListener('click', event => {
    const button=event.target.closest('[data-stats]');
    if (!button) return;
    switch (button.dataset.stats) {
      case 'section':
        section=button.dataset.section;
        api.render();
        document.getElementById('stats-'+section)?.focus({preventScroll:true});
        break;
      case 'period': {
        const db=api.getDb();
        preset=Number(button.dataset.days);
        if (preset) {end=api.today(); start=dateOffset(end,1-preset);}
        else {
          const dates=[api.today(),...Object.keys(db.weights),...Object.keys(db.measurements),...Object.values(db.sessions).map(s=>s.date)].sort();
          start=dates[0]; end=dates.at(-1);
        }
        api.render();
        break;
      }
      case 'exercise':
        exercise=button.dataset.exercise;
        api.render();
        document.getElementById('workout-metric')?.focus();
        break;
      case 'edit-record': {
        const date=button.dataset.date;
        const isWeight=!button.dataset.metric;
        if (isWeight) weightDate=date;
        else measureDate=date;
        api.render();
        const entry=document.getElementById('measurement-entry');
        if (entry) entry.open=true;
        const form=document.querySelector('[data-stats-form="'+(isWeight?'weight':'measurements')+'"]');
        form?.querySelector(isWeight?'[name="kg"]':'[name="'+button.dataset.metric+'"]')?.focus();
        break;
      }
      case 'raw': {
        const raw=localStorage.getItem(C.WORKOUT_KEY);
        if (raw!==null) api.download('MOY_PUT_recovery.json',raw,'application/json');
        break;
      }
    }
  });
}

function recordValues(type,date) {
  const db=api.getDb();
  return type==='weight' ? {kg:C.weightSeries(db,date,date).last} : (db.measurements[date] || {});
}

function changeRecordDate(form,date) {
  const type=form.dataset.statsForm;
  if (type==='weight') weightDate=date;
  else measureDate=date;
  const saved=recordValues(type,date);
  for (const input of form.querySelectorAll('[data-record-value]')) {
    // Keep typed values if the user picks their date after entering the measurement.
    const modified=input.value!==input.defaultValue;
    const value=modified?input.value:String(saved[input.name]??'');
    input.defaultValue=String(saved[input.name]??'');
    input.value=value;
  }
}

function saveRecord(type,fields) {
  const date=fields.get('date'), db=api.getDb();
  if (!C.dateValid(date)) throw Error('Проверь дату записи');
  if (type==='weight') {
    const value=C.positive(fields.get('kg'),'Вес тела');
    if (!api.commit({...db,weights:{...db.weights,[date]:value}})) return false;
    weightDate=date;
    api.toast('Вес тела записан');
  } else {
    const entered={};
    for (const id of Object.keys(C.MEASUREMENTS)) {
      const value=fields.get(id);
      if (value!==null && String(value).trim()!=='') entered[id]=value;
    }
    const values=C.measurementValues(entered), previous=db.measurements[date]||{};
    const measurements={...db.measurements,[date]:{...previous,...values}};
    if (!api.commit({...db,measurements})) return false;
    const changed=Object.keys(values).filter(id=>values[id]!==previous[id]);
    if (changed.length && !changed.includes(metric)) metric=changed.includes('thigh')?'thigh':changed[0];
    measureDate=date;
    api.toast('Замеры записаны');
  }
  if (date<start || date>end) {
    if (date<start) start=date;
    if (date>end) end=date;
    if (preset!==0) preset=null;
  }
  return true;
}

function chart(points, name, unit) {
  if (!points.length) return '<p class="footnote">За выбранный период записей пока нет.</p>';
  const W=360, H=130, left=38, right=16, top=12, bottom=25;
  const values = points.map(p => p.value);
  const low=Math.min(...values), high=Math.max(...values);
  const padding = (high - low) * 0.1 || Math.max(1, high * 0.02);
  const min = Math.max(0, low - padding), max = high + padding;
  const first = Date.parse(points[0].date), last = Date.parse(points.at(-1).date);
  const x = p => first === last ? (W+left-right)/2 : left + (Date.parse(p.date)-first)/(last-first)*(W-left-right);
  const y = value => top + (max-value)/(max-min)*(H-top-bottom);
  const grid = [min,(min+max)/2,max].map(v=>`<line x1="${left}" x2="${W-right}" y1="${y(v)}" y2="${y(v)}" class="chart-grid"/><text x="${left-6}" y="${y(v)+4}" text-anchor="end">${fmt(v)}</text>`).join('');
  const dots = points.map(p=>`<circle cx="${x(p)}" cy="${y(p.value)}" r="3" class="chart-point"><title>${p.date} · ${fmt(p.value,2)} ${api.esc(unit)}</title></circle>`).join('');
  return `<svg class="trend-chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="${api.esc(name)}"><title>${api.esc(name)}</title>${grid}<polyline class="chart-line" points="${points.map(p=>x(p)+','+y(p.value)).join(' ')}"/>${dots}<text x="${left}" y="${H-5}">${dateLabel(points[0].date)}</text>${last===first?'':`<text x="${W-right}" y="${H-5}" text-anchor="end">${dateLabel(points.at(-1).date)}</text>`}</svg>`;
}


function trendSummary(series,unit) {
  if (!series.points.length) return '';
  const first=series.points[0], last=series.points.at(-1);
  const latest=`<div class="trend-value">${fmt(last.value,2)} <small>${unit}</small></div>`;
  if (series.change===null) return latest+`<p class="footnote">Первая запись за период · ${fullDate(first.date)}. После второй появится изменение.</p>`;
  const percent=series.percent===null?'':` · ${signed(series.percent,1)}%`;
  return latest+`<p class="trend-change">${signed(series.change)} ${unit}${percent} за период</p><p class="trend-baseline">Первая запись — ${fmt(first.value,2)} ${unit} (${fullDate(first.date)}). Последняя — ${fullDate(last.date)}.</p>`;
}

function changeFromPrevious(points,index) {
  return index?signed(points[index].value-points[index-1].value):'—';
}

function renderTraining(db) {
  const all=new Map(Object.entries(api.workouts).filter(([day])=>day==='pull'||day==='push').flatMap(([,w])=>w.exercises).map(ex=>[ex.id,ex]));
  for (const session of Object.values(db.sessions)) {
    for (const ex of C.sessionExercises(api.workouts,session)) {
      if (!all.has(ex.id) && session.exercises[ex.id]?.some(set=>set.done)) all.set(ex.id,ex);
    }
  }
  const oldCalf=Object.fromEntries(Object.entries(db.sessions).filter(([,s])=>(s.program??1)<5));
  if(Object.values(oldCalf).some(s=>s.exercises.singleCalf?.some(v=>v.done))) all.set('singleCalfReps',{...api.workouts.push.programs[4].find(ex=>ex.id==='singleCalf'),id:'singleCalfReps',name:'Подъём на носок — прежние повторы'});
  const summaries=Array.from(all.values(),ex=>({
    ex, series:C.workoutSeries(ex.id==='singleCalfReps'?oldCalf:db.sessions,ex.id==='singleCalfReps'?'singleCalf':ex.id,start,end,Boolean(ex.load))
  }));
  const gains=summaries.filter(row=>row.ex.load && row.series.points.length);
  const selection=summaries.find(row=>row.ex.id===exercise) || gains[0] || summaries.find(row=>row.series.points.length) || summaries[0];
  const {ex,series}=selection, unit=ex.load?'кг':ex.unit;
  const options=Array.from(all.values(),item=>`<option value="${item.id}" ${item.id===ex.id?'selected':''}>${api.esc(item.name)}</option>`).join('');
  const overview=gains.length?`<details class="cardflat gains-list" ${gains.length<=4?'open':''}><summary>Прибавка рабочих весов</summary>
    <p class="footnote">Первый и последний рабочий вес за выбранный период. Нажми на упражнение, чтобы открыть его график.</p>
    <div class="data-table"><table><thead><tr><th>Упражнение</th><th>Было, кг</th><th>Стало, кг</th><th>Δ, кг</th></tr></thead><tbody>${gains.map(row=>`<tr><td><button class="row-link" data-stats="exercise" data-exercise="${row.ex.id}">${api.esc(row.ex.name)}</button></td><td>${fmt(row.series.first,2)}</td><td>${fmt(row.series.last,2)}</td><td>${row.series.change===null?'—':signed(row.series.change)}</td></tr>`).join('')}</tbody></table></div></details>`:'';
  const history=series.points.length?`<details class="data-table" open><summary>По тренировкам</summary>
    <table><thead><tr><th>Дата</th><th>${unit}</th><th>Δ, ${unit}</th>${ex.load?'<th>Повторы</th>':''}<th>Подходы</th></tr></thead>
    <tbody>${series.points.map((p,i)=>`<tr><td>${fullDate(p.date)}</td><td>${fmt(p.value,2)}</td><td>${changeFromPrevious(series.points,i)}</td>${ex.load?`<td>${p.count}</td>`:''}<td>${p.sets}</td></tr>`).join('')}</tbody></table></details>`:'';
  return `${overview}<section class="cardflat" id="workout-trend"><h2>Прогресс по упражнению</h2><label class="select-field">Упражнение<select id="workout-metric">${options}</select></label>
    ${trendSummary(series,unit)}${chart(series.points,ex.name,unit)}
    <p class="footnote">${ex.load?'Учитывается наибольший вес в отмеченном подходе каждой тренировки. В подтягиваниях записывай добавочный вес.':'Учитывается лучший результат из отмеченных подходов каждой тренировки.'}</p>${history}</section>`;
}

function bodyHistory(series,id) {
  if (!series.points.length) return '';
  const unit=id?'см':'кг';
  return `<details class="data-table"><summary>История записей</summary><table><thead><tr><th>Дата</th><th>${unit}</th><th>К прошлой записи, ${unit}</th></tr></thead>
    <tbody>${series.points.map((p,i)=>`<tr><td><button class="row-link" data-stats="edit-record" data-date="${p.date}" data-metric="${id}">${fullDate(p.date)}</button></td><td>${fmt(p.value,2)}</td><td>${changeFromPrevious(series.points,i)}</td></tr>`).join('')}</tbody></table></details>`;
}

function renderWeight(db) {
  const weights=C.weightSeries(db,start,end), saved=recordValues('weight',weightDate);
  return `<section class="cardflat"><h2>Взвешивание</h2><form data-stats-form="weight"><div class="field-grid">
    <label>Дата взвешивания<input type="date" name="date" data-record-date value="${weightDate}" required></label>
    <label>Вес, кг<input type="number" name="kg" data-record-value step="0.1" min="0.1" inputmode="decimal" value="${api.esc(saved.kg??'')}" required></label></div>
    <button class="secondary wide space-top">Записать вес тела</button></form></section>
    <section class="cardflat" id="body-weight-trend"><h2>Собственный вес</h2>${trendSummary(weights,'кг')}${chart(weights.points,'Собственный вес','кг')}${bodyHistory(weights,'')}
    <p class="footnote">График учитывает и вес из тренировок. Если за одну дату указаны оба значения, используется отдельное взвешивание.</p></section>`;
}

function renderMeasurements(db) {
  const items=Object.entries(C.MEASUREMENTS).map(([id,label])=>({id,label,series:C.measurementSeries(db.measurements,id,start,end)}));
  const thigh=items.find(item=>item.id==='thigh');
  const current=items.find(item=>item.id===metric) || (thigh.series.points.length?thigh:items.find(item=>item.series.points.length)) || thigh;
  const values=recordValues('measurements',measureDate);
  const fields=items.map(({id,label})=>`<label>${label}<input type="number" name="${id}" data-record-value step="0.1" min="0.1" inputmode="decimal" value="${api.esc(values[id]??'')}"></label>`).join('');
  const options=items.map(({id,label})=>`<option value="${id}" ${id===current.id?'selected':''}>${label}</option>`).join('');
  return `<details class="cardflat stats-entry" id="measurement-entry" ${Object.keys(db.measurements).length?'':'open'}><summary>Внести замеры</summary>
    <form data-stats-form="measurements"><label class="select-field">Дата замеров<input type="date" name="date" value="${measureDate}" data-record-date required></label>
    <p class="footnote">Обхваты в сантиметрах. Заполняй только измеренные поля. Для рук и ног каждый раз выбирай одну и ту же сторону.</p>
    <div class="field-grid">${fields}</div><button class="secondary wide space-top">Сохранить замеры</button></form></details>
    <section class="cardflat" id="measurement-trend"><h2>Обхваты тела</h2><label class="select-field">Показатель<select id="measurement-metric">${options}</select></label>
    ${trendSummary(current.series,'см')}${chart(current.series.points,current.label,'см')}${bodyHistory(current.series,current.id)}</section>`;
}

function renderAnalytics(anthropometry=false) {
  const db=api.getDb();
  const tabs=Object.entries(SECTIONS).map(([id,label])=>`<button id="stats-${id}" type="button" data-stats="section" data-section="${id}" aria-pressed="${section===id}">${label}</button>`).join('');
  const shortcuts=[[7,'7 дней'],[30,'30 дней'],[90,'90 дней'],[0,'Всё время']].map(([n,label])=>`<button type="button" class="chip ${preset===n?'selected':''}" data-stats="period" data-days="${n}" aria-pressed="${preset===n}">${label}</button>`).join('');
  const content=anthropometry?renderMeasurements(db):section==='weight'?renderWeight(db):renderTraining(db);
  return `<div class="topline"><button class="textlink" data-action="nav" data-screen="history">История тренировок →</button></div><h1>${anthropometry?'Антропометрия':'Статистика'}</h1>
    ${anthropometry?'':`<div class="stats-tabs" role="group" aria-label="Виды статистики">${tabs}</div>`}
    <div class="stats-period"><div class="range-shortcuts">${shortcuts}</div>
    <details class="custom-period"><summary>Период · ${fullDate(start)} — ${fullDate(end)}</summary><form data-stats-form="range"><div class="field-grid">
    <label>Начало периода<input name="start" type="date" value="${start}" required></label><label>Конец периода<input name="end" type="date" value="${end}" required></label></div>
    <button class="ghost wide space-top">Применить период</button></form></details></div>${content}`;
}

function renderData() {
  const error=api.getError();
  return `${error?`<div class="notice">${api.esc(error)} <button class="ghost wide space-top" data-stats="raw">Скачать исходные данные</button></div>`:''}
    <section class="cardflat"><h2>Копия и перенос данных</h2><p class="footnote">Полная копия JSON переносит тренировки, черновики, вес тела и замеры в сантиметрах. При объединении добавятся недостающие записи.</p>
    <button class="secondary wide" data-action="export-json">Скачать полную копию</button>
    <label class="file-button">Загрузить JSON или CSV<input id="backup-import" type="file" accept=".json,.csv,application/json,text/csv" aria-label="Загрузить JSON или CSV"></label>
    <p class="footnote">Поддерживаются копии предыдущих версий и CSV истории с выполненными подходами.</p></section>`;
}
async function previewImport(file) {
  try {
    if (!api.canWrite()) return;
    const text=await file.text();
    const csv=/\.csv$/i.test(file.name);
    const incoming=csv?{sessions:C.parseWorkoutCSV(text,api.workouts).sessions}:C.parseBackup(text,api.workouts).workouts;
    const merged=C.mergeWorkouts(api.getDb(),incoming);
    pendingImport=incoming;
    const weights=Object.keys(incoming.weights||{}).filter(date=>!Object.hasOwn(api.getDb().weights,date)).length;
    api.confirmModal('Импорт записей',`Новых тренировок — ${merged.addedSessions}, подходов — ${merged.addedSets}, взвешиваний — ${weights}, замеров в сантиметрах — ${merged.addedMeasurements}. Совпавшие записи сохранят свои значения.`,'confirm-import','Объединить записи');
  } catch (error) { pendingImport=null; api.toast(error.message); }
}
function confirmImport() {
  if (!pendingImport || !api.canWrite()) return;
  const result=C.mergeWorkouts(api.getDb(),pendingImport);
  if (!api.commit(result.db)) return;
  pendingImport=null;
  document.getElementById('modal-root').innerHTML='';
  api.render(); api.toast('Записи объединены');
}
function exportAll() {
  if (!api.canWrite()) return;
  const backup={app:'moy-put',version:4,exportedAt:new Date().toISOString(),workouts:api.getDb()};
  api.download('MOY_PUT_backup_'+api.today()+'.json',JSON.stringify(backup,null,2),'application/json;charset=utf-8');
  api.toast('Резервная копия подготовлена');
}
window.StatsUI={init,renderAnalytics,renderAnthropometry:()=>renderAnalytics(true),renderData,confirmImport,exportAll};
})();
