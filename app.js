(()=>{
'use strict';
const KEY='moyput_workouts_v1';const timerKey='moyput_timer_v1';
const days=['ВС','ПН','ВТ','СР','ЧТ','ПТ','СБ'];const months=['января','февраля','марта','апреля','мая','июня','июля','августа','сентября','октября','ноября','декабря'];
const icons={home:'<path d="m3 10 9-7 9 7v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/><path d="M9 21v-8h6v8"/>',history:'<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',guide:'<rect x="4" y="3" width="16" height="18" rx="2"/><path d="M8 8h8M8 12h8M8 16h6"/>',settings:'<path d="M4 7h16M4 12h16M4 17h16"/><circle cx="9" cy="7" r="2" fill="#111b26"/><circle cx="15" cy="12" r="2" fill="#111b26"/><circle cx="10" cy="17" r="2" fill="#111b26"/>'};
icons.analytics='<path d="M4 20h17M7 16v-5M12 16V5M17 16V8"/>';
const svg=i=>`<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${icons[i]}</svg>`;
const esc=v=>String(v??'').replace(/[&<>"']/g,x=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[x]));
const idate=d=>`${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;
const parseDate=s=>{const [y,m,d]=s.split('-').map(Number);return new Date(y,m-1,d,12,0,0)};
const shortDate=s=>{const d=parseDate(s);return `${d.getDate()} ${months[d.getMonth()]}`};
const dateTimeString=s=>new Intl.DateTimeFormat('ru-RU',{weekday:'long',day:'numeric',month:'long'}).format(parseDate(s));
const today=new Date();
const nextDate=day=>{const d=new Date();let diff=(workouts[day].weekday-d.getDay()+7)%7;d.setDate(d.getDate()+diff);return idate(d)};
const initialDay=()=>{const w=today.getDay();return w===1?'pull':w===3?'calis':w===5?'push':w===0?'pull':w===2?'calis':w===4?'push':'pull'};
let selected=initialDay(),selectedDate=nextDate(selected),activeScreen='home',expanded=null,openedGuide='frog',weekOffset=0,toastTimeout=null;
// If the next scheduled workout falls next week, open that week by default.
{const d=new Date(),sunday=new Date(d.getFullYear(),d.getMonth(),d.getDate()+(7-d.getDay())%7);if(selectedDate>idate(sunday))weekOffset=1;}
let workoutReadError='',workoutSnapshot=null;
function updateDraftPrograms(sessions){
  const today=idate(new Date());
  for (const session of Object.values(sessions)) {
    if (session.program===3 && session.date>=today && !session.completedAt && !session.importedFrom) {
      session.program=PROGRAM;
    }
  }
}
function loadDb(){
  let stored;
  try {
    workoutSnapshot=localStorage.getItem(KEY);
    stored=workoutSnapshot?JSON.parse(workoutSnapshot):{sessions:{}};
    const result=TrackerCore.validateWorkouts(stored,workouts);
    if (!Object.hasOwn(stored,'weights')) {
      // Up to v2 daily weigh-ins were stored separately. Only copy that field.
      try {
        const previous=JSON.parse(localStorage.getItem('moyput_life_v2') || 'null');
        for (const [date,kg] of Object.entries(previous?.weights || {})) {
          if (TrackerCore.dateValid(date) && TrackerCore.number(kg)>0) result.weights[date]=TrackerCore.number(kg);
        }
      } catch { /* The workout store is independent of the old optional store. */ }
    }
    updateDraftPrograms(result.sessions);
    return result;
  } catch {
    workoutReadError='Не удалось прочитать тренировки. Исходные данные доступны в разделе «Данные».';
    return {sessions:{},weights:{},measurements:{}};
  }
}
let db=loadDb();
function canWriteWorkouts(){try{if(!workoutReadError&&localStorage.getItem(KEY)!==workoutSnapshot)workoutReadError='Данные изменены в другой вкладке. Перезагрузи приложение, чтобы продолжить.'}catch(e){workoutReadError='Хранилище недоступно. Сохрани резервную копию.'}if(workoutReadError){toast(workoutReadError);return false}return true}
function commit(next=db){
  if (!canWriteWorkouts()) return false;
  try {
    // Import replaces the sessions map. Normal edits already use the current draft plan.
    if (next.sessions!==db.sessions) updateDraftPrograms(next.sessions);
    const raw=JSON.stringify(next);
    localStorage.setItem(KEY,raw);
    workoutSnapshot=raw; db=next;
    return true;
  } catch {
    db=loadDb();
    toast('Не удалось записать изменения на устройстве');
    return false;
  }
}
function keyFor(){return selected+'__'+selectedDate}
function sessionHasInput(session){
  if (session.completedAt || session.importedFrom || session.notes || session.rpe || session.bodyWeight) return true;
  return TrackerCore.sessionExercises(workouts,session).some(ex=>(session.exercises[ex.id] || []).some(set=>{
    if (set.done || (set.count!=null && set.count!=='')) return true;
    if (set.weight==null || set.weight==='') return false;
    const suggestion=getPreviousWeight(session.day,ex.id,session.date) ?? ex.kg;
    return String(set.weight)!==String(suggestion??'');
  }));
}
function getSession(){
  const stored=db.sessions[keyFor()];
  // v2 rendered and later persisted untouched cards for dates that were only visited.
  if (stored && (stored.program || stored.date<'2026-12-05' || sessionHasInput(stored))) return stored;
  return {day:selected,date:selectedDate,program:PROGRAM,bodyWeight:'',notes:'',rpe:'',exercises:{},completedAt:null};
}
function editSession(){
  const session=getSession();
  db.sessions[keyFor()]=session;
  return session;
}
function getExSets(ex, edit=false){
  const session=edit?editSession():getSession();
  const saved=session.exercises[ex.id] || [];
  const sets=edit?saved:saved.slice();
  const suggested=getPreviousWeight(session.day,ex.id,session.date) ?? ex.kg ?? '';
  while(sets.length<ex.sets) sets.push({weight:ex.load?String(suggested):'',count:'',done:false});
  if(edit) session.exercises[ex.id]=sets;
  return sets;
}
function getPreviousWeight(day,eid,before){const a=Object.values(db.sessions).filter(s=>s.day===day&&s.exercises&&s.exercises[eid]&&s.date<before).sort((a,b)=>b.date.localeCompare(a.date));for(const s of a){const sets=s.exercises[eid]||[];const first=sets.find(v=>v.done&&v.weight!==''&&v.weight!==null);if(first)return first.weight}return null}
function progress(s=getSession()){
  let total=0,done=0;
  for(const ex of TrackerCore.sessionExercises(workouts,s)){
    const sets=s.exercises[ex.id]||[];
    total+=Math.max(ex.sets,sets.length);
    done+=sets.filter(set=>set.done).length;
  }
  return {total,done,pct:total?Math.round(done/total*100):0};
}
function totalWorkouts(){return Object.values(db.sessions).filter(s=>s.completedAt||s.importedFrom==='csv').length}
function allSets(){return Object.values(db.sessions).reduce((acc,s)=>acc+Object.values(s.exercises||{}).flat().filter(x=>x.done).length,0)}
function weeklyDates(){const now=new Date();const offset=(now.getDay()+6)%7;const mon=new Date(now.getFullYear(),now.getMonth(),now.getDate()-offset+7*weekOffset);return Array.from({length:7},(_,i)=>{const d=new Date(mon);d.setDate(mon.getDate()+i);return d})}
function workoutHeader(){const w=workouts[selected],p=progress();return `
  <div class="topline"><span class="pill">НЕДЕЛЯ СИЛЫ</span><span class="muted mini">ПН · СР · ПТ / 07:00</span></div>
  <div class="hero"><div class="pill blue">${esc(w.day)} / 07:00</div><h1>${esc(w.title)}</h1><p>${getSession().program===PROGRAM?esc(w.subtitle):'Запись по предыдущей программе'}</p>
  <div class="stats"><div class="stat"><div class="statstrong">${TrackerCore.sessionExercises(workouts,getSession()).length}</div><div class="statlabel">упражнений</div></div><div class="stat"><div class="statstrong">${p.done}/${p.total}</div><div class="statlabel">подходов</div></div><div class="stat"><div class="statstrong">${totalWorkouts()}</div><div class="statlabel">тренировок</div></div></div></div>`}
function renderWeek(){return `<div class="sectionhead"><h2>Расписание недели</h2><div style="display:flex;gap:6px"><button class="iconbutton" style="width:32px;height:32px" data-action="prev-week" aria-label="Предыдущая неделя">‹</button><button class="iconbutton" style="width:32px;height:32px" data-action="next-week" aria-label="Следующая неделя">›</button></div></div><div class="weekrow">${weeklyDates().map(d=>{const w=d.getDay();const work=w===1||w===3||w===5;return `<button class="day ${idate(d)===selectedDate?'active':''} ${work?'workout':''}" data-action="pick-day" data-day="${w}" data-date="${idate(d)}" aria-label="${esc(dateTimeString(idate(d)))}"><b>${days[w]}</b><span>${d.getDate()}</span></button>`}).join('')}</div>`}
function renderWorkoutTabs(){return `<div class="worktabs" role="tablist" aria-label="Тип тренировки">${[['pull','ПН · ТЯНИ'],['calis','СР · НАВЫК'],['push','ПТ · ТОЛКАЙ']].map(([w,title])=>`<button class="worktab ${selected===w?'selected':''}" data-action="worktab" data-workout="${w}" role="tab" aria-selected="${selected===w}">${title}</button>`).join('')}</div>`}
function renderExercise(ex,idx){const sets=getExSets(ex);const n=sets.filter(x=>x.done).length;const isOpen=expanded===ex.id;const unit=ex.unit==='сек'?'сек':ex.unit==='попыток'?'попыток':'повт.';const inputs=sets.map((st,i)=>`<div class="setrow ${ex.load?'':'bodyonly'}"><div class="setlabel">${i+1}</div>${ex.load?`<label><div class="fieldlabel">Вес, кг</div><input data-field="weight" data-ex="${ex.id}" data-set="${i}" type="number" min="0" step="0.25" inputmode="decimal" placeholder="—" value="${esc(st.weight)}" aria-label="${esc(ex.name)} вес подхода ${i+1}"></label>`:''}<label><div class="fieldlabel">${unit}</div><input data-field="count" data-ex="${ex.id}" data-set="${i}" type="number" min="0" step="1" inputmode="numeric" placeholder="0" value="${esc(st.count)}" aria-label="${esc(ex.name)} количество подхода ${i+1}"></label><button class="donebutton ${st.done?'done':''}" data-action="toggle-set" data-ex="${ex.id}" data-set="${i}" aria-label="${st.done?'Снять отметку':'Отметить выполнение'} подхода ${i+1}">✓</button></div>`).join('');
return `<article class="card ${isOpen?'open':''}"><button class="cardhead" data-action="expand" data-ex="${ex.id}" aria-expanded="${isOpen}"><span class="number">${String(idx+1).padStart(2,'0')}</span><div class="extext"><h3>${esc(ex.name)}</h3><div class="muted">${ex.sets} × ${esc(ex.range)} ${esc(ex.unit)}${ex.perSide?' на сторону':''}${ex.baseline?' · ориентир '+esc(ex.baseline):''}</div></div><span class="status" style="color:${n===sets.length?'var(--accent)':''}">${n}/${sets.length}</span><span class="chevron">⌄</span></button>${isOpen?`<div class="cardbody"><div class="line"></div><p class="detailscue">${esc(ex.cue)}</p>${inputs}<div class="lastline"><span class="hint">${ex.load?'Записывай вес в килограммах.':'Указывай секунды, попытки или повторения.'}</span>${selected==='calis'&&getSession().program===PROGRAM&&workouts.calis.exercises.some(entry=>entry.id===ex.id)?`<button class="textlink" data-action="learn" data-ex="${ex.id}">Техника →</button>`:`<button class="textlink" data-action="start-timer" data-seconds="${ex.rest}">Отдых ${ex.rest} с</button>`}</div><div class="toolrow"><button class="ghost" data-action="start-timer" data-seconds="60">Таймер 1:00</button><button class="ghost" data-action="start-timer" data-seconds="90">Таймер 1:30</button><button class="ghost" data-action="start-timer" data-seconds="120">Таймер 2:00</button></div></div>`:''}</article>`}
function renderExercises(session){
  const entries=TrackerCore.sessionExercises(workouts,session);
  let group='';
  const cards=entries.map((ex,i)=>{
    const heading=ex.block && ex.block!==group?`<h2 class="workout-block" id="block-${ex.id}">${esc(ex.block)}</h2>`:'';
    group=ex.block;
    return heading+renderExercise(ex,i);
  }).join('');
  if (session.program!==PROGRAM) return cards;
  if (session.day!=='calis') return `<p class="footnote">Подбери вес с запасом около двух повторов. Когда достигнешь верхней границы во всех подходах с той же техникой, попробуй следующий небольшой шаг веса.</p>${cards}`;
  return `<p class="footnote">Начинай со стоек, пока плечи и запястья свежие. В отжиманиях оставляй 2–3 повтора в запасе, особенно перед пятничными жимами.</p><nav class="block-links" aria-label="Блоки среды"><a href="#block-frog">Навыки</a><a href="#block-pike">Отжимания</a><a href="#block-crunch">Пресс</a></nav>${cards}`;
}
function renderHome(){const sess=getSession(),p=progress();return `${workoutHeader()}${renderWeek()}${renderWorkoutTabs()}<div class="sessionline"><div class="datefield"><label>Дата тренировки<input data-field="session-date" type="date" value="${selectedDate}"></label></div><div class="bodyfield"><label>Вес тела, кг<input data-field="bodyWeight" type="number" step="0.1" min="1" inputmode="decimal" placeholder="Напр. 68" value="${esc(sess.bodyWeight)}"></label></div></div><div class="hline"><h2>Упражнения</h2><span class="microcopy">${p.pct}% выполнено</span></div><div class="progressbar"><div class="progressfill" style="width:${p.pct}%"></div></div>${renderExercises(sess)}<div class="cardflat notearea"><label for="notes">Заметки после тренировки</label><textarea id="notes" rows="2" data-field="notes" placeholder="Как чувствовали себя плечи, что удалось улучшить">${esc(sess.notes)}</textarea><label style="margin-top:12px" for="rpe">Сложность тренировки (1–10)</label><input style="width:86px" type="number" min="1" max="10" id="rpe" data-field="rpe" inputmode="numeric" value="${esc(sess.rpe)}" placeholder="7"></div><button class="primary" data-action="finish">${sess.completedAt?'✓ Тренировка сохранена · обновить':'Сохранить тренировку'}</button><div class="footnote">Все записи сохраняются автоматически в памяти этого устройства. Для сохранности регулярно делай резервную копию в разделе «Данные».</div>`}
function renderHistory(){const sessions=Object.values(db.sessions).filter(s=>s.completedAt||Object.values(s.exercises||{}).flat().some(x=>x.done)).sort((a,b)=>b.date.localeCompare(a.date));return `<div class="topline"><span class="pill blue">ПРОГРЕСС</span><span class="muted mini">Дневник результатов</span></div><h1>История</h1><p class="muted small" style="margin:10px 0 19px">Все тренировки, рабочие веса и удержания стойки — в одном месте.</p><div class="stats" style="margin:0 0 18px"><div class="stat"><div class="statstrong">${totalWorkouts()}</div><div class="statlabel">занятий</div></div><div class="stat"><div class="statstrong">${allSets()}</div><div class="statlabel">подходов</div></div><div class="stat"><div class="statstrong">${sessions.length}</div><div class="statlabel">записей</div></div></div>${sessions.length?`<div class="cardflat"><h2>Последние занятия</h2>${sessions.map(s=>{const w=workouts[s.day];const n=Object.values(s.exercises||{}).flat().filter(v=>v.done).length;const t=progress(s).total;return `<button class="historyitem" data-action="history-detail" data-key="${esc(s.day+'__'+s.date)}"><div><div class="histtitle">${esc(w.title)} · ${shortDate(s.date)}</div><div class="histmeta">${n} из ${t} подходов · ${s.bodyWeight?esc(s.bodyWeight)+' кг':'вес тела не указан'}</div></div><span class="status">${s.completedAt?'✓':'…'} →</span></button>`}).join('')}</div>`:`<div class="empty">Пока нет записей. Открой «Тренировки», заполни подходы и нажми «Сохранить тренировку».</div>`}<button class="ghost" style="width:100%" data-action="export-csv">Экспортировать историю в CSV</button>`}
function renderGuide(){
  const entries=workouts.calis.exercises;
  let group='';
  return `<h1>Техника среды</h1><p class="footnote">Перед стойками разомни запястья и плечи. Для баланса у стены сначала освой вход и контролируемый выход на свободном месте.</p>${entries.map(ex=>{
    const heading=ex.block===group?'':`<h2 class="workout-block">${esc(ex.block)}</h2>`;
    group=ex.block;
    return `${heading}<div class="guideblock"><button class="guidehead" data-action="guide-expand" data-ex="${ex.id}" aria-expanded="${openedGuide===ex.id}"><span>${esc(ex.name)}</span><span class="chevron">${openedGuide===ex.id?'⌃':'⌄'}</span></button>${openedGuide===ex.id?`<div class="guidecontent"><p>${esc(ex.cue)}</p><p class="footnote">${ex.sets} × ${esc(ex.range)} ${esc(ex.unit)}${ex.perSide?' на сторону':''}. Отдых ${ex.rest} с.</p></div>`:''}</div>`;
  }).join('')}`;
}
function renderSettings(){return `<div class="topline"><span class="pill gray">МОИ ДАННЫЕ</span><span class="muted mini">МОЙ ПУТЬ · 3.1.0</span></div><h1>Данные</h1>${StatsUI.renderData()}<div class="cardflat"><h2>История тренировок</h2><button class="ghost wide space-top" data-action="nav" data-screen="history">Открыть историю</button><button class="ghost wide space-top" data-action="export-csv">Выгрузить тренировки в CSV</button></div><div class="cardflat"><h2>На главном экране iPhone</h2><p class="footnote">Открой сайт в Safari. В меню «Поделиться» выбери «На экран Домой» и нажми «Добавить». После первого открытия с интернетом тренировки, техника и статистика доступны офлайн.</p><p class="footnote">Программа тренировок доступна по этой же ссылке. Чтобы перенести свои записи, скачай полную копию на старом устройстве и сохрани файл JSON в «Файлы» на iPhone. Открой приложение с иконки, выбери «Загрузить JSON или CSV» и нажми «Объединить записи».</p></div>`}
function renderNav(){const buttons=[['home','Тренировки'],['analytics','Статистика'],['guide','Техника'],['settings','Данные']];document.getElementById('bottomnav').innerHTML=buttons.map(([key,name])=>`<button class="navbutton ${activeScreen===key?'active':''}" data-action="nav" data-screen="${key}" aria-current="${activeScreen===key?'page':'false'}">${svg(key)}<span>${name}</span></button>`).join('')}
function render(){document.getElementById('app').innerHTML=`<header><div class="brand"><div class="logo" aria-hidden="true">M</div><div><div class="eyebrow">МОЙ ПУТЬ · 2026</div><div class="brandname">ДНЕВНИК ТРЕНИРОВОК</div></div></div><button class="iconbutton" data-action="nav" data-screen="settings" title="Данные">${svg('settings')}</button></header>`+({home:renderHome,history:renderHistory,guide:renderGuide,settings:renderSettings,analytics:StatsUI.renderAnalytics}[activeScreen]||renderHome)();renderNav();drawTimer()}
function toast(message){const el=document.getElementById('toast');el.textContent=message;el.classList.add('show');clearTimeout(toastTimeout);toastTimeout=setTimeout(()=>el.classList.remove('show'),2900)}
function confirmModal(title,body,action,label){const root=document.getElementById('modal-root');root.innerHTML=`<div class="modalOverlay" role="dialog" aria-modal="true"><div class="modal"><div class="modalhead"><h2>${esc(title)}</h2><button class="close" data-action="close-modal">Закрыть</button></div><p class="muted">${esc(body)}</p><button class="primary" data-action="${action}">${esc(label)}</button></div></div>`}
function setField(el){
  const field=el.dataset.field;
  if(field==='session-date'){
    if(TrackerCore.dateValid(el.value)){selectedDate=el.value;expanded=null;render();}
    return;
  }
  if(!canWriteWorkouts())return;
  const n=TrackerCore.number(el.value);
  if(field!=='notes' && el.value!=='' && (n===null || n<0 ||
    (field==='bodyWeight' && n===0) || (field==='rpe' && (!Number.isInteger(n) || n<1 || n>10)) ||
    (field==='count' && !Number.isInteger(n)))) return;
  if(['bodyWeight','notes','rpe'].includes(field)){
    editSession()[field]=el.value;commit();return;
  }
  if(!['count','weight'].includes(field))return;
  const ex=TrackerCore.sessionExercises(workouts,getSession()).find(entry=>entry.id===el.dataset.ex);
  if(!ex)return;
  const set=getExSets(ex,true)[Number(el.dataset.set)];
  if(set){set[field]=el.value;set.done=false;commit();}
}
function showHistoryDetail(k){const s=db.sessions[k];if(!s)return;const w=workouts[s.day];const content=TrackerCore.sessionExercises(workouts,s).map(ex=>{const items=s.exercises?.[ex.id]||[];if(!items.some(v=>v.done))return '';const readable=items.map((v,i)=>v.done?`${i+1}: ${ex.load&&v.weight!==''?v.weight+' кг × ':''}${v.count} ${ex.unit}${ex.perSide?' на сторону':''}`:null).filter(Boolean);return `<li><b>${esc(ex.name)}</b><div class="muted small">${esc(readable.join(' · '))}</div></li>`}).join('');document.getElementById('modal-root').innerHTML=`<div class="modalOverlay" role="dialog" aria-modal="true"><div class="modal"><div class="modalhead"><h2>${esc(w.title)} · ${shortDate(s.date)}</h2><button class="close" data-action="close-modal">Закрыть</button></div><p class="muted small">Вес тела: ${s.bodyWeight?esc(s.bodyWeight)+' кг':'—'} · Сложность: ${esc(s.rpe||'—')}/10</p><ul class="listless" style="margin-top:12px">${content||'<li>Пока нет отмеченных подходов</li>'}</ul>${s.notes?`<p class="muted small" style="margin-top:12px">${esc(s.notes)}</p>`:''}<button class="primary" data-action="edit-session" data-key="${esc(k)}">Открыть тренировку</button></div></div>`}
function download(name,text,mime){const blob=new Blob([text],{type:mime});const url=URL.createObjectURL(blob);const a=document.createElement('a');a.href=url;a.download=name;document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),5000)}

function exportCSV(){const rows=[['Дата','День','Упражнение','Подход','Вес кг','Повторы/секунды/попытки','Единица','Вес тела кг','Сложность','Заметки','Версия программы']];Object.values(db.sessions).sort((a,b)=>a.date.localeCompare(b.date)).forEach(s=>{TrackerCore.sessionExercises(workouts,s).forEach(ex=>{(s.exercises?.[ex.id]||[]).forEach((v,i)=>{if(v.done)rows.push([s.date,workouts[s.day].title,ex.name,i+1,v.weight||'',v.count,ex.unit,s.bodyWeight||'',s.rpe||'',s.notes||'',s.program||1])})})});if(rows.length===1){toast('Нет выполненных подходов для экспорта');return}const q=v=>`"${String(v??'').replace(/"/g,'""')}"`;download('MOY_PUT_history_'+idate(new Date())+'.csv','\ufeff'+rows.map(r=>r.map(q).join(';')).join('\r\n'),'text/csv;charset=utf-8');toast('История CSV подготовлена')}
let timerDeadline=0;try{timerDeadline=Number(localStorage.getItem(timerKey))||0}catch(e){}
let timerCompletedToast=false;
function timerRemaining(){return Math.max(0,Math.ceil((timerDeadline-Date.now())/1000))}
function drawTimer(){const root=document.getElementById('timer-root');if(!timerDeadline){root.innerHTML='';return}const left=timerRemaining();root.innerHTML=`<div class="timerbar"><div><div class="timersmall">${left?'ОТДЫХ МЕЖДУ ПОДХОДАМИ':'ОТДЫХ ЗАВЕРШЁН'}</div><div class="timertime" id="timer-count">${String(Math.floor(left/60)).padStart(2,'0')}:${String(left%60).padStart(2,'0')}</div></div><button data-action="stop-timer">${left?'Стоп':'Готово'} ✕</button></div>`}
function handleTimer(){if(!timerDeadline)return;const r=timerRemaining();const counter=document.getElementById('timer-count');if(counter)counter.textContent=`${String(Math.floor(r/60)).padStart(2,'0')}:${String(r%60).padStart(2,'0')}`;if(!r&&!timerCompletedToast){timerCompletedToast=true;toast('Отдых закончился — следующий подход');drawTimer()}}
setInterval(handleTimer,1000);
document.body.addEventListener('input',e=>{if(e.target.matches('[data-field]')&&e.target.dataset.field!=='session-date')setField(e.target)});
document.body.addEventListener('change',e=>{if(e.target.matches('[data-field="session-date"]'))setField(e.target)});
document.body.addEventListener('click',e=>{const b=e.target.closest('[data-action]');if(!b)return;const a=b.dataset.action;
if(['toggle-set','finish'].includes(a)&&!canWriteWorkouts())return;
switch(a){
case 'nav':activeScreen=b.dataset.screen;expanded=null;render();window.scrollTo(0,0);break;
case 'worktab':selected=b.dataset.workout;selectedDate=idate(weeklyDates()[workouts[selected].weekday-1]);expanded=null;render();break;
case 'expand':expanded=expanded===b.dataset.ex?null:b.dataset.ex;render();break;
case 'pick-day':{const w=Number(b.dataset.day),which=w===1?'pull':w===3?'calis':w===5?'push':null;if(!which){toast('В этот день по плану восстановление');return}selected=which;selectedDate=b.dataset.date;expanded=null;render();break}
case 'prev-week':weekOffset--;render();break;
case 'next-week':weekOffset++;render();break;
case 'toggle-set':{const ex=TrackerCore.sessionExercises(workouts,getSession()).find(v=>v.id===b.dataset.ex);const st=getExSets(ex,true)[Number(b.dataset.set)];if(!st.done&&(!st.count||Number(st.count)<=0)){toast('Сначала укажи повторы, секунды или попытки');return}st.done=!st.done;commit();render();break}
case 'finish':{const p=progress();if(!p.done){toast('Отметь хотя бы один выполненный подход');return}const s=editSession();s.completedAt=new Date().toISOString();if(!commit())return;render();toast(`Тренировка записана: ${p.done} подходов`);break}
case 'start-timer':{timerDeadline=Date.now()+Number(b.dataset.seconds)*1000;timerCompletedToast=false;try{localStorage.setItem(timerKey,String(timerDeadline))}catch(e){}drawTimer();break}
case 'stop-timer':{timerDeadline=0;try{localStorage.removeItem(timerKey)}catch(e){}drawTimer();break}
case 'learn':openedGuide=b.dataset.ex;activeScreen='guide';render();window.scrollTo(0,0);setTimeout(()=>document.querySelector('.guideblock:has(.guidehead[data-ex="'+openedGuide+'"])')?.scrollIntoView({block:'start',behavior:'smooth'}),70);break;
case 'guide-expand':openedGuide=openedGuide===b.dataset.ex?'':b.dataset.ex;render();break;
case 'history-detail':showHistoryDetail(b.dataset.key);break;
case 'close-modal':document.getElementById('modal-root').innerHTML='';break;
case 'edit-session':{const s=db.sessions[b.dataset.key];if(!s)return;selected=s.day;selectedDate=s.date;activeScreen='home';expanded=null;document.getElementById('modal-root').innerHTML='';render();window.scrollTo(0,0);break}
case 'confirm-import':StatsUI.confirmImport();break;
case 'export-json':StatsUI.exportAll();break;
case 'export-csv':exportCSV();break;



}
});
window.addEventListener('storage',e=>{if(e.key===KEY||e.key===null)canWriteWorkouts();});
StatsUI.init({workouts,getDb:()=>db,getError:()=>workoutReadError,canWrite:canWriteWorkouts,commit,confirmModal,render,toast,esc,download,today:()=>idate(new Date())});
render();
if('serviceWorker'in navigator&&(location.protocol==='https:'||['localhost','127.0.0.1','[::1]'].includes(location.hostname))){window.addEventListener('load',()=>navigator.serviceWorker.register('./sw.js',{updateViaCache:'none'}).catch(()=>{}))}
})();
