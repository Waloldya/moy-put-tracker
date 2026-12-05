(function statsModule(){
'use strict';
const C = TrackerCore;
const fmt = (n, digits = 1) => n == null ? '—' : new Intl.NumberFormat('ru-RU', {maximumFractionDigits: digits}).format(n);
const dateOffset = (date, days) => {
  const d = new Date(date + 'T12:00:00Z');
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
};
let api, start, end, exercise = 'bridge', pendingImport = null;
const dateLabel = value => value.slice(8) + '.' + value.slice(5, 7);
function init(bridge) {
  api = bridge;
  end = api.today();
  start = dateOffset(end, -29);
  document.body.addEventListener('change', event => {
    if (event.target.id === 'workout-metric') {
      exercise = event.target.value;
      api.render();
      document.getElementById('workout-metric')?.focus({preventScroll:true});
    }
    if (event.target.id === 'backup-import' && event.target.files?.length) {
      previewImport(event.target.files[0]);
      event.target.value = '';
    }
  });
  document.body.addEventListener('submit', event => {
    const form = event.target.closest('[data-stats-form]');
    if (!form) return;
    event.preventDefault();
    const fields = new FormData(form);
    try {
      if (form.dataset.statsForm === 'weight') {
        const date = fields.get('date'), value = C.positive(fields.get('kg'), 'Вес тела');
        if (!C.dateValid(date)) throw Error('Проверь дату измерения');
        const db = api.getDb();
        if (!api.commit({...db, weights:{...db.weights, [date]:value}})) return;
        start = date < start ? date : start;
        end = date > end ? date : end;
        api.toast('Вес тела записан');
      } else {
        const a = fields.get('start'), b = fields.get('end');
        C.dates(a,b);
        start = a; end = b;
      }
      api.render();
    } catch (error) { api.toast(error.message); }
  });
  document.body.addEventListener('click', event => {
    const button = event.target.closest('[data-stats]');
    if (!button) return;
    switch (button.dataset.stats) {
      case 'period': {
        const db = api.getDb(), n = Number(button.dataset.days);
        const allDates = [api.today(), ...Object.keys(db.weights), ...Object.values(db.sessions).map(s => s.date)].sort();
        end = n ? api.today() : allDates.at(-1);
        start = n ? dateOffset(end, 1 - n) : allDates[0];
        api.render(); break;
      }
      case 'raw': {
        const raw = localStorage.getItem(C.WORKOUT_KEY);
        if (raw !== null) api.download('MOY_PUT_recovery.json', raw, 'application/json');
        break;
      }
    }
  });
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
function changeText(series, unit) {
  if (series.change === null) return '';
  const n = series.change;
  return `<p class="trend-change">${n>=0?'+':''}${fmt(n,2)} ${unit}${series.percent===null?'':` · ${series.percent>=0?'+':''}${fmt(series.percent)}%`} за период</p>`;
}
function renderAnalytics() {
  const db = api.getDb(), weights = C.weightSeries(db,start,end);
  const all = new Map(Object.values(api.workouts).flatMap(w=>w.exercises).map(ex=>[ex.id,ex]));
  for (const session of Object.values(db.sessions)) {
    for (const ex of C.sessionExercises(api.workouts,session)) {
      if (!all.has(ex.id) && session.exercises[ex.id]?.some(set=>set.done)) all.set(ex.id,ex);
    }
  }
  const ex=all.get(exercise)||all.values().next().value;
  const series=C.workoutSeries(db.sessions,ex.id,start,end,Boolean(ex.load)), unit=ex.load?'кг':ex.unit;
  const opts=Array.from(all.values(), e=>`<option value="${e.id}" ${e.id===ex.id?'selected':''}>${api.esc(e.name)}</option>`).join('');
  return `<div class="topline"><button class="textlink" data-action="nav" data-screen="history">История тренировок →</button></div><h1>Статистика</h1>
    <form class="cardflat range-form" data-stats-form="range"><div class="field-grid"><label>Начало периода<input name="start" type="date" value="${start}" required></label><label>Конец периода<input name="end" type="date" value="${end}" required></label></div>
    <div class="range-shortcuts">${[[7,'7 дней'],[30,'30 дней'],[90,'90 дней'],[0,'Всё время']].map(([n,label])=>`<button type="button" class="chip" data-stats="period" data-days="${n}">${label}</button>`).join('')}</div><button class="secondary wide">Применить период</button></form>
    <section class="cardflat" id="workout-trend"><h2>Рабочие веса и навыки</h2><label class="select-field">Упражнение<select id="workout-metric">${opts}</select></label>
    <div class="trend-value">${fmt(series.last,2)} <small>${unit}</small></div>${changeText(series,unit)}${chart(series.points,ex.name,unit)}
    <p class="footnote">${ex.load?'Лучший рабочий вес за тренировку. Для подтягиваний учитывается добавочный вес.':'Лучший результат среди выполненных подходов за тренировку.'}</p>
    <details class="data-table" open><summary>Подходы для сравнения</summary><table><thead><tr><th>Дата</th><th>${unit}</th>${ex.load?'<th>Повторы</th>':''}<th>Подходов</th></tr></thead><tbody>${series.points.map(p=>`<tr><td>${p.date}</td><td>${fmt(p.value,2)}</td>${ex.load?`<td>${p.count}</td>`:''}<td>${p.sets}</td></tr>`).join('')}</tbody></table></details></section>
    <section class="cardflat"><h2>Вес тела</h2><div class="trend-value">${fmt(weights.last,2)} <small>кг</small></div>${changeText(weights,'кг')}${chart(weights.points,'Вес тела','кг')}
    <details class="data-table"><summary>Записи веса</summary><table><thead><tr><th>Дата</th><th>кг</th></tr></thead><tbody>${weights.points.map(p=>`<tr><td>${p.date}</td><td>${fmt(p.value,2)}</td></tr>`).join('')}</tbody></table></details>
    <form data-stats-form="weight"><div class="field-grid"><label>Дата измерения<input name="date" type="date" value="${api.today()}" required></label><label>Вес, кг<input name="kg" type="number" step="0.1" min="0.1" inputmode="decimal" required></label></div><button class="ghost wide space-top">Записать вес тела</button></form></section>`;
}
function renderData() {
  const error=api.getError();
  return `${error?`<div class="notice">${api.esc(error)} <button class="ghost wide space-top" data-stats="raw">Скачать исходные данные</button></div>`:''}
    <section class="cardflat"><h2>Копия и перенос данных</h2><p class="footnote">JSON включает тренировки, черновики и измерения веса тела. При загрузке копии добавляются недостающие записи.</p>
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
    api.confirmModal('Импорт записей',`Новых тренировок — ${merged.addedSessions}, подходов — ${merged.addedSets}, измерений веса — ${weights}. Совпавшие записи сохранят свои значения.`,'confirm-import','Объединить записи');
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
  const backup={app:'moy-put',version:3,exportedAt:new Date().toISOString(),workouts:api.getDb()};
  api.download('MOY_PUT_backup_'+api.today()+'.json',JSON.stringify(backup,null,2),'application/json;charset=utf-8');
  api.toast('Резервная копия подготовлена');
}
window.StatsUI={init,renderAnalytics,renderData,confirmImport,exportAll};
})();
