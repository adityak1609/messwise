import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { ArrowDownToLine, CalendarDays, Check, ClipboardCheck, CookingPot, Loader2, Plus, ReceiptText, Trash2 } from 'lucide-react';
import type { WasteRecord } from '../lib/domain';
import { dailyMenu } from '../lib/menu';
import { awsMealRepository, exportMeals, localMealRepository, MEAL_STORAGE_KEY, type MealRepository } from '../lib/mealRepository';
import { attendanceHistory, cookingTarget, dishRate, recentMedian, evaluateAttendance, forecastAttendance, mealKey, normalizeDish, PLANNING_MEALS, validMealService, type MealService, type PlanningMeal } from '../lib/planning';
import { SAMPLE_MEAL_SERVICES, SAMPLE_PLAN_DATE, sampleMenu } from '../lib/planningSample';
import { number, prettyDate, today, type Mode } from '../lib/presentation';
import { draftKey,useFormDraft } from '../lib/formDraft';
import { loadPlans, PLAN_KEY, MENU_KEY, saveMenuBook, weeklySlot, publishPlan, type MenuBook, type KitchenPlan } from '../lib/kitchenPlans';
import { Modal } from './Modal';

const dishNames = (menu: string) => menu.split(/[,;\n]/).map(name => name.trim()).filter(Boolean);
const label = (meal: string) => meal[0].toUpperCase() + meal.slice(1);
const failure = (e: unknown) => e instanceof Error ? e.message : 'Could not save. Try again.';
export type ServiceSelection = {date: string; meal: PlanningMeal};

export function MealPlanner({ mode, records, onStart, initial }: { mode: Mode; records: WasteRecord[]; onStart: () => void; initial?: ServiceSelection }) {
  const repo = mode === 'aws' ? awsMealRepository : localMealRepository;
  const [date, setDate] = useState(initial?.date ?? (mode === 'demo' ? SAMPLE_PLAN_DATE : today()));
  const [meal, setMeal] = useState<PlanningMeal>(initial?.meal ?? 'lunch');
  const [data, setData] = useState<{services: MealService[]; plans: KitchenPlan[]; kitchen: string | null; book:MenuBook} | null>(null);
  const [error, setError] = useState(''), [refresh, setRefresh] = useState(0);
  const [editing, setEditing] = useState<MealService | 'new' | null>(null), [removing, setRemoving] = useState<MealService | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    let active = true;
    setError(''); setData(null);
    Promise.all([mode === 'demo' ? Promise.resolve(SAMPLE_MEAL_SERVICES) : repo.list(), loadPlans(mode)])
      .then(([services, plans]) => {
        if (services.some(row => validMealService(row))) throw new Error('Could not read meal history.');
        if (active) setData({services, ...plans});
      }).catch(e => { if (active) setError(failure(e)); });
    return () => { active = false; };
  }, [mode, repo, refresh]);
  useEffect(() => {
    const changed = (e: StorageEvent) => { if (mode === 'local' && [null, MEAL_STORAGE_KEY, PLAN_KEY,MENU_KEY].includes(e.key)) setRefresh(n => n + 1); };
    window.addEventListener('storage', changed); return () => window.removeEventListener('storage', changed);
  }, [mode]);
  const plan = data?.plans.find(p => p.date === date && p.meal === meal);
  const actual = data?.services.find(p => p.date === date && p.meal === meal);
  const history = useMemo(() => attendanceHistory(data?.services ?? [], mode === 'demo' || data?.kitchen ? [] : records), [data, records, mode]);
  const reload = () => setRefresh(n => n + 1);
  async function remove() {
    if (!removing) return;
    setBusy(true);
    try { await repo.remove(removing); setRemoving(null); reload(); } catch (e) { setError(failure(e)); setRemoving(null); }
    finally { setBusy(false); }
  }
  return <div className="planning-page">
    <div className="service-picker">
      <div className="picker-emblem" aria-hidden="true"><CalendarDays size={23} /></div>
      <label>Plan date<input type="date" value={date} onChange={e => setDate(e.target.value)} /></label>
      <label>Meal to prepare<select value={meal} onChange={e => setMeal(e.target.value as PlanningMeal)}>{PLANNING_MEALS.map(m => <option key={m} value={m}>{label(m)}</option>)}</select></label>
      {data?.kitchen && <strong className="picker-kitchen"><CookingPot size={16} aria-hidden="true" />{data.kitchen}</strong>}
    </div>
    {error && <div className="error-banner" role="alert">{error}<button onClick={reload}>Reload</button></div>}
    {!data && !error && <p className="loading-panel" role="status"><Loader2 className="spin" size={18} aria-hidden="true" />Loading service…</p>}
    {data && date && <>
      <PlanEditor key={[mode,date,meal,plan?.version].join('/')} mode={mode} date={date} meal={meal} plan={plan} actual={actual} history={history} book={data.book} plans={data.plans} onBook={book => setData({...data,book})}
        onStart={onStart} onSaved={reload} onCloseout={() => mode === 'demo' ? onStart() : setEditing(actual ?? 'new')} />
      <details className="card service-history"><summary>Meal history ({data.services.length})</summary>
        {data.plans.length > 0 && <><h3>Published plans</h3><ul className="plan-links">{[...data.plans].sort((a,b) => b.date.localeCompare(a.date)).map(row => <li key={mealKey(row)}><button className="text-button" onClick={() => {setDate(row.date);setMeal(row.meal);}}>{prettyDate(row.date)} · {label(row.meal)} · {row.diners} diners</button></li>)}</ul></>}
        <div className="card-heading"><h2>{mode === 'demo' ? 'Sample meal history' : 'Recorded meal history'}</h2><button className="button small secondary" disabled={!data.services.length} onClick={() => exportMeals(data.services, mode === 'demo')}><ArrowDownToLine size={15}/>Export history</button></div>
        {data.services.length === 0 ? <p>No meals recorded yet.</p> : <div className="table-scroll"><table><thead><tr><th>Date</th><th>Meal</th><th>Diners</th><th>Menu</th><th/></tr></thead><tbody>{[...data.services].sort((a,b) => b.date.localeCompare(a.date)).map(row => <tr key={mealKey(row)}><td>{prettyDate(row.date)}</td><td>{label(row.meal)}</td><td>{row.attendance}</td><td>{row.menu}</td><td>{mode !== 'demo' && <button className="text-button" onClick={() => setEditing(row)}>Edit</button>}</td></tr>)}</tbody></table></div>}
      </details>
    </>}
    {editing && <MealActualForm existing={editing === 'new' ? null : editing} selection={{date,meal}} plan={editing === 'new' ? plan : undefined} repo={repo} onClose={() => setEditing(null)} onSaved={() => {setEditing(null); reload();}} onRemove={row => {setEditing(null); setRemoving(row);}}/>}
    {removing && <Modal title="Remove this meal record?" onClose={() => !busy && setRemoving(null)}><div className="modal-actions"><button className="button secondary" disabled={busy} onClick={() => setRemoving(null)}>Keep meal</button><button className="button danger" disabled={busy} onClick={remove}>Remove meal</button></div></Modal>}
  </div>;
}

type EditorProps = ServiceSelection & {
  book:MenuBook; plans:KitchenPlan[]; onBook:(book:MenuBook)=>void; mode: Mode; history: MealService[]; plan?: KitchenPlan; actual?: MealService;
  onStart: () => void; onSaved: () => void; onCloseout: () => void;
};
function PlanEditor({mode,date,meal,history,book,plans,onBook,plan,actual,onStart,onSaved,onCloseout}: EditorProps) {
  const {field,discard} = useFormDraft(draftKey(mode,'plan.'+date+'.'+meal+'.'+(plan?.version ?? 'new')),{
    menu:plan?.menu ?? book.week[weeklySlot(date,meal)] ?? (mode === 'demo' ? sampleMenu(date,meal) : dailyMenu(date)[meal]),count:plan ? String(plan.diners) : '',
    buffer:String(plan?.buffer ?? 0),owner:plan?.approvedBy ?? '',reason:plan?.reason ?? '',
    portions:Object.fromEntries((plan?.dishes ?? []).map(d => [normalizeDish(d.name),String(d.grams)])) as Record<string,string>
  });
  const [menu,setMenu] = field('menu'), [count,setCount] = field('count'), [buffer,setBuffer] = field('buffer');
  const [owner,setOwner] = field('owner'), [reason,setReason] = field('reason'), [portions,setPortions] = field('portions');
  const [editing,setEditing] = useState(!plan && !actual);
  const [error,setError] = useState(''), [busy,setBusy] = useState(false);
  const [alias,setAlias] = useState(''),[canonical,setCanonical] = useState(''),[menuMessage,setMenuMessage] = useState('');
  const knownName = (name:string) => Object.hasOwn(book.aliases,normalizeDish(name)) ? book.aliases[normalizeDish(name)] : name;
  const canonicalMenu = (text:string) => dishNames(text).map(knownName).join(', ');
  const normalizedHistory = useMemo(() => history.map(row => ({...row,menu:canonicalMenu(row.menu),dishes:row.dishes.map(d => ({...d,name:knownName(d.name)}))})),[history,book]);
  const forecast = forecastAttendance(normalizedHistory,date,meal,canonicalMenu(menu));
  const evaluation = evaluateAttendance(normalizedHistory,date,meal);
  const diners = count === '' ? forecast?.expected ?? 0 : Number(count);
  const dishes = [...new Map(dishNames(menu).map(n => [normalizeDish(n),n])).values()];
  const targets = dishes.map(name => {
    const key = normalizeDish(name), rate = dishRate(normalizedHistory,date,meal,knownName(name)).gramsPerDiner;
    const input = portions[key] ?? (rate == null ? '' : String(Math.round(rate * 10) / 10));
    const kg = buffer === '' ? null : cookingTarget(diners, Number(input), Number(buffer));
    return {name,key,input,grams:Number(input),kg};
  });
  const lastWeek = new Date(date + 'T12:00:00Z'); lastWeek.setUTCDate(lastWeek.getUTCDate() - 7);
  const previous = history.find(row => row.meal === meal && row.date === lastWeek.toISOString().slice(0,10)) ??
    [...history].reverse().find(row => row.meal === meal && row.date < date);
  async function saveMenu(change: 'repeat'|'copy'|'alias') {
    setMenuMessage(''); setBusy(true); setError('');
    try {
      const next = {...book,week:{...book.week},aliases:{...book.aliases}};
      if (change === 'repeat') next.week[weeklySlot(date,meal)] = menu.trim();
      if (change === 'alias') next.aliases[normalizeDish(alias)] = canonical.trim();
      if (change === 'copy') {
        const start = new Date(date+'T12:00:00Z');
        start.setUTCDate(start.getUTCDate() - ((start.getUTCDay()+6)%7) - 7);
        const end = new Date(start); end.setUTCDate(end.getUTCDate()+7);
        const rows = [...plans,...history].filter(r => r.date >= start.toISOString().slice(0,10) && r.date < end.toISOString().slice(0,10));
        if (!rows.length) throw new Error('No menus were recorded last week.');
        for (const row of rows) next.week[weeklySlot(row.date,row.meal)] = row.menu;
      }
      onBook(await saveMenuBook(mode,next));
      if (change === 'copy' && next.week[weeklySlot(date,meal)]) setMenu(next.week[weeklySlot(date,meal)]);
      setMenuMessage(change === 'alias' ? 'Dish alias saved.' : 'Weekly menu saved.');
    } catch(e) {setError(failure(e));} finally {setBusy(false);}
  }
  async function publish(e: FormEvent) {
    e.preventDefault();
    if (mode === 'demo') { onStart(); return; }
    setError(''); setBusy(true);
    try {
      await publishPlan(mode,{date,meal,menu,diners,forecast:forecast?.expected ?? null,median:recentMedian(normalizedHistory,date,meal),buffer:Number(buffer),approvedBy:owner.trim(),reason:reason.trim(),
        dishes:targets.filter(d => d.input.trim()).map(d => ({name:d.name,grams:d.grams,kg:d.kg ?? 0})),version:plan?.version});
      discard(); onSaved();
    } catch (e) { setError(failure(e)); } finally {setBusy(false);}
  }
  const status = actual ? 'Recorded' : plan ? 'Published' : 'Draft';
  return <section className="card service-editor" aria-labelledby="service-editor-title">
    <div className="card-heading">
      <div><p className="service-date">{prettyDate(date,{weekday:'long',day:'numeric',month:'long'})}</p><h2 id="service-editor-title">{label(meal)} {actual ? 'closeout' : 'plan'}</h2></div>
      <span className="status-pill" data-state={status.toLowerCase()}>{status}</span>
    </div>
    {editing ? <div className="planner-workbench">
    <aside className="forecast-sheet" aria-labelledby="forecast-sheet-title">
      <div className="forecast-sheet-heading"><ReceiptText size={22} aria-hidden="true" /><h3 id="forecast-sheet-title">Attendance forecast</h3></div>
      {forecast ? <>
        <p className="forecast-total"><strong data-wide={forecast.expected >= 100000}>{number(forecast.expected, 0)}</strong> expected diners</p>
        <dl className="forecast-basis-list">
          <div><dt>Earlier services</dt><dd>{forecast.references.length}</dd></div>
          <div><dt>Observed diners</dt><dd>{forecast.minimumObserved === forecast.maximumObserved ? forecast.minimumObserved : forecast.minimumObserved+'–'+forecast.maximumObserved}</dd></div>
        </dl>
        {evaluation.meanAbsoluteError !== null && <details><summary>Forecast details</summary><p>Average error across {evaluation.count} earlier forecasts was {number(evaluation.meanAbsoluteError)} diners. The recent-median baseline averaged {number(evaluation.baselineError!)} diners of error.</p></details>}
      </> : <p>An estimate appears after three earlier services.</p>}
    </aside>
    <form onSubmit={publish}><fieldset disabled={busy}>
      <label>Planned {meal} menu<textarea required maxLength={1000} value={menu} onChange={e => setMenu(e.target.value)} placeholder="Rice, dal, vegetables"/></label>
      {previous && <button type="button" className="text-button" onClick={() => setMenu(previous.menu)}>Use menu from {prettyDate(previous.date)}</button>}
      {mode !== 'demo' && <details className="extra-fields"><summary>Weekly menus</summary><div className="button-row">
        <button className="button secondary small" type="button" disabled={!menu.trim()} onClick={() => saveMenu('repeat')}>Repeat this menu each {prettyDate(date,{weekday:'long'})}</button>
        <button className="button secondary small" type="button" onClick={() => saveMenu('copy')}>Copy last week into rotation</button></div>
        <div className="form-grid"><label>Dish alias<input maxLength={100} value={alias} onChange={e=>setAlias(e.target.value)} placeholder="e.g. Chawal"/></label><label>Use history for<input maxLength={100} value={canonical} onChange={e=>setCanonical(e.target.value)} placeholder="e.g. Rice"/></label></div>
        <button className="text-button" type="button" disabled={!alias.trim() || !canonical.trim()} onClick={()=>saveMenu('alias')}>Save alias</button>{menuMessage && <p role="status">{menuMessage}</p>}</details>}
      <label>Planned {meal} diners<input type="number" required min="1" max="1000000" value={count || forecast?.expected || ''} onChange={e => setCount(e.target.value)}/></label><details className="extra-fields"><summary>Cooking quantities (optional)</summary><label>Kitchen buffer (%)<input type="number" required min="0" max="30" step="0.1" value={buffer} onChange={e => setBuffer(e.target.value)}/></label>
      {targets.map(d => <div className="portion-row" key={d.key}><label>{d.name} · grams per diner<input type="number" min="0.1" max="10000" step="0.1" aria-label={'Cooked grams per diner for '+d.name} value={d.input} onChange={e => setPortions({...portions,[d.key]:e.target.value})}/></label><strong>{d.kg == null ? '—' : number(d.kg)+' kg cooked'}</strong></div>)}
        <p className="input-note">Portions use cooked food issued per diner. Meals with stockouts are excluded.</p></details>
      <div className="form-grid"><label>Approved by<input required={mode !== 'demo'} maxLength={100} value={owner} onChange={e => setOwner(e.target.value)} placeholder="Your name"/></label><label>Handoff note (optional)<input maxLength={200} value={reason} onChange={e => setReason(e.target.value)} placeholder="e.g. Fewer diners during exams"/></label></div>
      {error && <div role="alert" className="field-error">{error}{/changed|closed|reload/i.test(error) && <button className="text-button" type="button" onClick={onSaved}>Reload service</button>}</div>}
      <div className="button-row"><button className="button primary" type="submit" formNoValidate={mode === 'demo'}>{mode === 'demo' ? 'Use my own data' : busy ? 'Publishing…' : 'Publish plan'}</button>{plan && <button type="button" className="button secondary" onClick={() => setEditing(false)}>Cancel</button>}</div>
    </fieldset></form>
    </div> : <div className="service-recap">
      {plan && <div className="recap-panel">
        <p className="recap-count">{plan.diners} planned diners</p>
        <p>Approved by {plan.approvedBy}</p>
        <p>{plan.menu}</p>
        {plan.dishes.length > 0 && <ul className="prep-list">{plan.dishes.map(d => <li key={d.name}>{d.name}<strong>{number(d.kg)} kg cooked</strong></li>)}</ul>}
        {plan.reason && <p>{plan.reason}</p>}
        {!actual && <button className="text-button" onClick={() => setEditing(true)}>Revise plan</button>}
      </div>}
      {actual && <div className="recap-panel">
        <p className="recap-count">{actual.attendance} diners served</p>
        <p>{actual.menu}</p>
        {plan && <p>Planned {plan.diners}{plan.forecast !== null && ' · Forecast '+plan.forecast}{plan.median != null && ' · Recent median '+plan.median} · Actual {actual.attendance}</p>}
        {actual.dishes.length > 0 && <ul className="prep-list">{actual.dishes.map(d => <li key={d.name}>{d.name} · {number(d.unservedKg * 100 / actual.attendance)} kg unserved per 100 diners{d.ranOut && ' · Ran out'}</li>)}</ul>}
      </div>}
    </div>}
    <div className="closeout-row"><button type="button" className="button secondary" disabled={busy} onClick={onCloseout}><ClipboardCheck size={16} />{actual ? 'Edit actual meal' : 'Record actual meal'}</button></div>
  </section>;
}

type DishDraft = { name: string; prepared: string; unserved: string; ranOut: boolean };
const emptyDish = (): DishDraft => ({ name: '', prepared: '', unserved: '', ranOut: false });
function MealActualForm({ existing, selection, plan, repo, onClose, onSaved, onRemove }: { existing: MealService | null; selection: ServiceSelection; plan?: KitchenPlan; repo: MealRepository; onClose: () => void; onSaved: () => void; onRemove: (service: MealService) => void }) {
  const initialDate = existing?.date ?? selection.date, initialMeal = existing?.meal ?? selection.meal;
  const {field,discard} = useFormDraft(draftKey(repo === awsMealRepository ? 'aws' : 'local','actual.'+initialDate+'.'+initialMeal+'.'+(existing?.version ?? 'new')),{
    date:initialDate,meal:initialMeal,menu:existing?.menu ?? plan?.menu ?? dailyMenu(initialDate)[initialMeal],menuEdited:!!existing || !!plan,
    attendance:existing ? String(existing.attendance) : '', dishes:existing?.dishes.length ? existing.dishes.map(d => ({name:d.name,prepared:String(d.preparedKg),unserved:String(d.unservedKg),ranOut:d.ranOut})) : plan ? [...new Set(dishNames(plan.menu))].slice(0,12).map(name => ({...emptyDish(),name})) : [emptyDish()]
  });
  const [date,setDate] = field('date'), [meal,setMeal] = field('meal'), [menu,setMenu] = field('menu'), [menuEdited,setMenuEdited] = field('menuEdited');
  const [attendance,setAttendance] = field('attendance'), [dishes,setDishes] = field('dishes');
  const [busy, setBusy] = useState(false), [error, setError] = useState('');
  function changeService(nextDate: string, nextMeal: PlanningMeal) { setDate(nextDate); setMeal(nextMeal); if (!menuEdited) setMenu(dailyMenu(nextDate)[nextMeal]); }
  function changeDish(index: number, values: Partial<DishDraft>) { setDishes(rows => rows.map((row, i) => i === index ? { ...row, ...values } : row)); }
  async function submit(event: FormEvent) {
    event.preventDefault(); if (busy) return; setError('');
    const entered = dishes.filter(row => row.prepared || row.unserved || row.ranOut || (row.name.trim() && !(plan && dishNames(plan.menu).includes(row.name.trim()))));
    if (entered.some(row => !row.name.trim() || row.prepared === '' || row.unserved === '')) { setError('For each prepared dish, enter its name, cooked prepared weight, and unserved weight. Remove empty dishes to record attendance only.'); return; }
    const service: MealService = { ...existing, date, meal, menu: menu.trim(), attendance: Number(attendance), dishes: entered.map(row => ({ name: row.name.trim(), preparedKg: Number(row.prepared), unservedKg: Number(row.unserved), ranOut: row.ranOut })) };
    const validation = validMealService(service); if (validation) { setError(validation); return; }
    setBusy(true);
    try { await repo.save(service); discard(); onSaved(); }
    catch (e) { setError(e instanceof Error ? e.message : 'Could not save meal.'); }
    finally { setBusy(false); }
  }
  return <Modal wide title={existing ? 'Edit actual meal' : 'Record actual meal'} onClose={() => !busy && onClose()}><form onSubmit={submit}><div className="editor-body"><p className="form-intro">Enter the actual headcount. Add weights if measured.</p><fieldset disabled={busy}>
    <div className="form-grid"><label>Service date<input type="date" required value={date} disabled={!!existing || !!plan} onChange={e => changeService(e.target.value, meal)} /></label><label>Service meal<select value={meal} disabled={!!existing || !!plan} onChange={e => changeService(date, e.target.value as PlanningMeal)}>{PLANNING_MEALS.map(item => <option key={item} value={item}>{label(item)}</option>)}</select></label></div>
    <label className="full-label">Actual diners<input type="number" required min="1" max="1000000" step="1" value={attendance} onChange={e => setAttendance(e.target.value)} /><span className="input-note">Count people served at this meal, not registered students or a daily total.</span></label>
    <label className="full-label">Served menu<textarea required maxLength={1000} rows={2} value={menu} onChange={e => { setMenu(e.target.value); setMenuEdited(true); }} placeholder="e.g. Rice, Dal" /></label>
    <details className="extra-fields" open={!!existing?.dishes.length || undefined}><summary>Dish weights (optional)</summary><p className="input-note">Weigh cooked food. Unserved food is what stayed in the serving containers.</p>
    <div className="prepared-dishes">{dishes.map((dish, index) => <div className="prepared-dish" key={index}><label>Dish name<input maxLength={100} aria-label={`Dish ${index + 1} name`} value={dish.name} onChange={e => changeDish(index, { name: e.target.value })} /></label><div className="form-grid"><label>Prepared cooked kg<input aria-label={`Dish ${index + 1} prepared kg`} type="number" min="0.001" max="100000" step="0.001" value={dish.prepared} onChange={e => changeDish(index, { prepared: e.target.value })} /></label><label>Unserved cooked kg<input aria-label={`Dish ${index + 1} unserved kg`} type="number" min="0" max="100000" step="0.001" value={dish.unserved} onChange={e => changeDish(index, { unserved: e.target.value })} /></label></div><div className="prepared-dish-footer"><label><input type="checkbox" checked={dish.ranOut} onChange={e => changeDish(index, { ranOut: e.target.checked })} />Ran out before everyone was served</label><button type="button" className="text-button" aria-label={`Remove dish ${index + 1}`} onClick={() => setDishes(rows => rows.filter((_, i) => i !== index))}><Trash2 size={14} />Remove</button></div></div>)}</div>
    <button type="button" className="button secondary small" disabled={dishes.length >= 12} onClick={() => setDishes(rows => [...rows, emptyDish()])}><Plus size={14} />Add prepared dish</button></details>
  </fieldset>{error && <p className="field-error" role="alert">{error}</p>}</div><div className="editor-footer">{existing ? <button type="button" className="text-button delete-link" disabled={busy} onClick={() => onRemove(existing)}><Trash2 size={14} />Remove meal</button> : <span className="editor-footer-note">Attendance and preparation stay separate from daily waste.</span>}<div><button type="button" className="button secondary" disabled={busy} onClick={() => {discard(); onClose();}}>Discard draft</button><button className="button primary" type="submit" disabled={busy}>{busy ? <Loader2 className="spin" size={15} /> : <Check size={15} />}Save actual meal</button></div></div></form></Modal>;
}
