import { useEffect, useRef, useState } from 'react';
import { ArrowDownToLine, ArrowRight, ArrowUpRight, CalendarDays, Camera, ChartNoAxesColumnIncreasing, Check, ChefHat, ChevronDown, ChevronRight, ClipboardList, Cloud, Database, FlaskConical, House, Info, LayoutDashboard, Loader2, Menu, Plus, Settings2, ShieldCheck, Sparkles, Target, Utensils, X } from 'lucide-react';
import { calculateSummary, dailyWastePoints, DEMO_RECORDS, type WasteRecord } from './lib/domain';
import { localRepository } from './lib/localRepository';
import { awsRepository, cloudConfigured, downloadRecords, isSignedIn } from './lib/repository';
import { Actions, DailyLog, EntryEditor, Modal, PhotoJournal, Settings, Empty, Metric } from './components';
import { number, prettyDate, today, type Mode, type View } from './lib/presentation';
import { PlatePilot } from './ui/PlatePilot';
import { loadPlans, type KitchenPlan, PLAN_KEY } from './lib/kitchenPlans';
import { localMealRepository, awsMealRepository, MEAL_STORAGE_KEY } from './lib/mealRepository';
import { MealPlanner, type ServiceSelection } from './ui/MealPlanner';

const names: Record<View, string> = { overview: 'Overview', log: 'Daily log', photos: 'Photo journal', pilot: 'Plate pilot', planner: 'Meal planner', actions: 'Action plan', settings: 'Data & AWS' };
const icons = { overview: LayoutDashboard, log: ClipboardList, photos: Camera, pilot: Sparkles, planner: Utensils, actions: Target, settings: Database };

export default function App() {
  const [view, setView] = useState<View>('overview');
  const [mode, setMode] = useState<Mode>(() => {
    try { const saved = localStorage.getItem('messwise.mode.v1'); return saved === 'local' || (saved === 'aws' && cloudConfigured && isSignedIn()) ? saved : 'demo'; }
    catch { return 'demo'; }
  });
  const [records, setRecords] = useState<WasteRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [toast, setToast] = useState('');
  const [editor, setEditor] = useState<WasteRecord | 'new' | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<WasteRecord | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [range, setRange] = useState('7');
  const [mobileNav, setMobileNav] = useState(false);
  const [sourceMenu, setSourceMenu] = useState(false);
  const switcher = useRef<HTMLDivElement>(null);
  const pageTitle = useRef<HTMLHeadingElement>(null);
  const [refresh, setRefresh] = useState(0);
  function closeNavigation() {
    setSourceMenu(false);
    setMobileNav(false);
    requestAnimationFrame(() => document.querySelector<HTMLButtonElement>('.mobile-menu')?.focus());
  }
  useEffect(() => {
    if (!mobileNav) return;
    const menu = document.getElementById('workspace-navigation');
    const focusFrame = requestAnimationFrame(() => menu?.querySelector<HTMLElement>('a,button')?.focus({preventScroll:true}));
    const close = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !e.defaultPrevented && !switcher.current?.querySelector('.source-popover')) closeNavigation();
      if (e.key === 'Tab' && menu) {
        const items = menu.querySelectorAll<HTMLElement>('a, button:not(:disabled)');
        const first = items[0], last = items[items.length - 1];
        if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last?.focus(); }
        if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first?.focus(); }
      }
    };
    const desktop = window.matchMedia('(min-width: 861px)');
    const closeOnDesktop = () => { if (desktop.matches) setMobileNav(false); };
    desktop.addEventListener('change', closeOnDesktop);
    window.addEventListener('keydown',close);
    return () => { cancelAnimationFrame(focusFrame); window.removeEventListener('keydown',close); desktop.removeEventListener('change', closeOnDesktop); };
  },[mobileNav]);
  useEffect(() => {
    if (!sourceMenu) return;
    const outside = (event: PointerEvent) => {
      if (!switcher.current?.contains(event.target as Node)) setSourceMenu(false);
    };
    const escape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      setSourceMenu(false);
      switcher.current?.querySelector<HTMLButtonElement>('.source-button')?.focus();
    };
    document.addEventListener('pointerdown', outside);
    document.addEventListener('keydown', escape);
    return () => { document.removeEventListener('pointerdown', outside); document.removeEventListener('keydown', escape); };
  }, [sourceMenu]);
  const repo = mode === 'aws' ? awsRepository : localRepository;

  useEffect(() => {
    let current = true; setLoading(true); setError(''); setRecords([]);
    const promise = mode === 'demo' ? Promise.resolve(DEMO_RECORDS) : repo.list();
    promise.then(data => { if (current) setRecords([...data].sort((a, b) => b.date.localeCompare(a.date))); })
      .catch(e => { if (current) setError(e instanceof Error ? e.message : 'Could not load your records.'); })
      .finally(() => { if (current) setLoading(false); });
    return () => { current = false; };
  }, [mode, repo, refresh]);
  useEffect(() => {
    try { localStorage.setItem('messwise.mode.v1', mode); } catch { /* Records repository reports storage errors. */ }
  }, [mode]);
  useEffect(() => { if (!toast) return; const timer = setTimeout(() => setToast(''), 7000); return () => clearTimeout(timer); }, [toast]);
  useEffect(() => {
    const callback = (event: StorageEvent) => {
      if (mode === 'local' && (event.key === 'messwise.v1' || event.key === null)) setRefresh(x => x + 1);
    };
    window.addEventListener('storage', callback);
    return () => window.removeEventListener('storage', callback);
  }, [mode]);

  const [selection, setSelection] = useState<ServiceSelection>();
  function openService(service: ServiceSelection) { setSelection(service); navigate('planner'); }
  function navigate(next: View) {
    setView(next); setMobileNav(false); setSourceMenu(false);
    document.documentElement.scrollTop = 0;
    requestAnimationFrame(() => pageTitle.current?.focus({preventScroll:true}));
  }
  function newEntry() { if (mode === 'demo') setMode('local'); setEditor('new'); }
  function switchMode(next: Mode) {
    setSourceMenu(false); setSelection(undefined);
    if (next === 'aws' && (!cloudConfigured || !isSignedIn())) { navigate('settings'); return; }
    setMode(next);
  }
  function selectSettingsWorkspace(next: Mode) {
    switchMode(next);
    if (next === 'aws' && cloudConfigured && isSignedIn()) navigate('overview');
  }
  async function save(record: WasteRecord) {
    await repo.save(record); setEditor(null); setRefresh(x => x + 1); setToast('Daily entry saved.');
  }
  async function updateAction(record: WasteRecord, status: NonNullable<WasteRecord['action']>['status']) {
    try {
      const current = (await repo.list()).find(row => row.id === record.id);
      if (!current?.action || current.action.status !== record.action?.status) throw new Error('This action changed. Review its latest status.');
      await repo.save({...current,action:{...current.action,status},updatedAt:new Date().toISOString()});
    }
    catch (e) { setToast(e instanceof Error ? e.message : 'Could not update this action.'); }
    finally {setRefresh(n => n + 1);}
  }
  async function removeEntry() {
    if (!confirmDelete) return; setDeleting(true);
    try { await repo.remove(confirmDelete.id, confirmDelete.version); setConfirmDelete(null); setEditor(null); setRefresh(x => x + 1); setToast('Entry removed.'); }
    catch (e) { setToast(e instanceof Error ? e.message : 'Could not remove this entry.'); }
    finally { setDeleting(false); }
  }
  const cutoff = new Date(`${records[0]?.date || '2026-10-08'}T12:00:00`);
  cutoff.setDate(cutoff.getDate() - Number(range) + 1);
  const filtered = range === 'all' ? records : records.filter(r => new Date(`${r.date}T12:00:00`) >= cutoff);
  const dateLabel = filtered.length ? `${prettyDate(filtered[filtered.length - 1].date)} – ${prettyDate(filtered[0].date, { day: 'numeric', month: 'short', year: 'numeric' })}` : 'No measurements yet';
  const openCount = records.filter(r => r.action && r.action.status !== 'completed').length;

  return <div className="app-shell">
    <a className="skip-link" href="#main-content" inert={mobileNav}>Skip to content</a>
    {mobileNav && <button className="nav-scrim" tabIndex={-1} aria-label="Close navigation" onClick={closeNavigation} />}
    <aside id="workspace-navigation" role={mobileNav ? 'dialog' : undefined} aria-modal={mobileNav || undefined} aria-label="Workspace navigation" className={`sidebar ${mobileNav ? 'is-open' : ''}`}>
      {mobileNav && <button className="drawer-close" aria-label="Close menu" onClick={closeNavigation}><X size={17}/></button>}
      <a className="brand" href="#" aria-label="MessWise overview" onClick={e => { e.preventDefault(); navigate('overview'); }}>
        <img src="/favicon.svg" alt="" width="38" height="38"/><span>MessWise<span className="brand-period">.</span></span>
      </a>

      <span className="nav-label">Workspace</span>
      <nav aria-label="Main navigation">{(['overview', 'planner', 'log', 'actions', 'photos', 'pilot'] as const).map(item => {
        const Icon = icons[item];
        return <div key={item}>{item === 'photos' && <span className="nav-label secondary-label">Field tools</span>}
          <button className={`nav-item ${view === item ? 'active' : ''}`} onClick={() => navigate(item)} aria-current={view === item ? 'page' : undefined}>
            <Icon size={18}/><span>{names[item]}</span>{item === 'actions' && openCount > 0 && <span className="nav-count">{openCount}</span>}
          </button></div>;
      })}</nav>
      <div className="sidebar-bottom">
        <div className="mode-note">
          {mode === 'demo' ? <><FlaskConical size={18}/><p>You’re viewing fictional sample data.</p><button onClick={() => {switchMode('local'); setMobileNav(false);}}>Use my own data <ArrowRight size={14}/></button></>
            : <>{mode === 'local' ? <ShieldCheck size={18}/> : <Cloud size={18}/>}<p>{mode === 'local' ? 'Your records are saved in this browser on this device.' : 'Connected to your private AWS workspace.'}</p><button onClick={() => navigate('settings')}>{mode === 'local' ? 'AWS connection' : 'Connection details'} <ArrowRight size={14}/></button></>}
        </div>
        <button className={`nav-item ${view === 'settings' ? 'active' : ''}`} onClick={() => navigate('settings')} aria-current={view === 'settings' ? 'page' : undefined}><Database size={18}/><span>Data &amp; AWS</span></button>
        <div className="source-control" ref={switcher}>
          <button className="source-button" aria-expanded={sourceMenu} aria-controls={sourceMenu ? 'workspace-options' : undefined} onClick={() => setSourceMenu(!sourceMenu)}>
            <span className="source-icon"><ChefHat size={20} /></span>
            <span>{mode === 'demo' ? 'Sample workspace' : mode === 'aws' ? 'AWS workspace' : 'My workspace'}<small>{mode === 'demo' ? 'Example kitchen' : mode === 'aws' ? 'Private cloud storage' : 'Saved on this device'}</small></span><ChevronDown size={15}/>
          </button>
          {sourceMenu && <div className="source-popover" id="workspace-options">{([['demo', 'Sample workspace'], ['local', 'My workspace · this device'], ['aws', 'AWS workspace']] as const).map(([value, label]) => <button key={value} aria-pressed={mode === value} onClick={() => {switchMode(value); if (mobileNav) closeNavigation();}}>{label}{mode === value && <Check size={14}/>}</button>)}</div>}
        </div>
      </div>
    </aside>
    <div className="main-shell" inert={mobileNav}>
      <header className="topbar">
        <div className="breadcrumb"><House className="desktop-panel" size={15}/><button className="icon-button mobile-menu" aria-controls="workspace-navigation" aria-expanded={mobileNav} aria-label="Open navigation" onClick={() => setMobileNav(true)}><Menu size={21}/></button><span className="desktop-crumb">Workspace</span><span className="mobile-brand">MessWise<span>.</span></span><ChevronRight className="crumb-separator" size={13}/><strong>{names[view]}</strong></div>
        <div className="topbar-right"><span className="workspace-status" data-mode={mode}><i/>{mode === 'demo' ? 'Sample data' : mode === 'local' ? 'On this device' : 'Cloud connected'}</span><button className="icon-button profile" aria-label="Open data and settings" onClick={() => navigate('settings')}><Settings2 size={17}/></button></div>
      </header>
      <main id="main-content" tabIndex={-1}>
        <div className="page-heading"><div><h1 ref={pageTitle} tabIndex={-1}>{view === 'overview' ? 'Today’s service' : names[view]}</h1>{view === 'overview' && <div className="service-date-line"><CalendarDays size={15}/><time dateTime={today()}>{prettyDate(today(), { weekday:'long', day:'numeric', month:'long', year:'numeric' })}</time></div>}</div>{view !== 'settings' && view !== 'pilot' && view !== 'planner' && <button className="button secondary add-entry" onClick={newEntry}><Plus size={17}/> Add daily entry</button>}</div>
        {error && <div role="alert" className="error-banner"><Info size={18} /><span>{error}</span><button onClick={() => setRefresh(x => x + 1)}>Retry</button></div>}
        {loading && view !== 'settings' ? <div className="loading-panel"><Loader2 className="spin" /> Loading your workspace…</div> : <>
          {view === 'overview' && <ServiceHome key={mode} mode={mode} onOpen={openService} />}
          {view === 'overview' && !error && <Overview records={filtered} allRecords={records} mode={mode} range={range} setRange={setRange} dateLabel={dateLabel} onNew={newEntry} onView={navigate} onEdit={setEditor} />}
          {view === 'pilot' && <PlatePilot mode={mode} photoRepo={repo} onStart={() => setMode('local')} />}
          {view === 'planner' && <MealPlanner key={mode} initial={selection} mode={mode} records={records} onStart={() => setMode('local')} />}
          {view === 'log' && !error && <DailyLog records={records} onNew={newEntry} onEdit={setEditor} />}
          {view === 'photos' && !error && <PhotoJournal records={records} repo={repo} onNew={newEntry} />}
          {view === 'actions' && !error && <Actions records={records} demo={mode === 'demo'} onNew={newEntry} onEdit={setEditor} onStatus={updateAction} />}
          {view === 'settings' && <Settings mode={mode} records={records} onMode={selectSettingsWorkspace} notify={setToast} />}
        </>}
      </main>
    </div>
    {editor && <EntryEditor key={editor === 'new' ? 'new' : editor.id} record={editor === 'new' ? null : editor} readOnly={mode === 'demo' && editor !== 'new'} repo={repo} onClose={() => setEditor(null)} onSave={save} onDelete={setConfirmDelete} onNew={() => { setEditor(null); newEntry(); }} />}
    {confirmDelete && <Modal title="Remove this daily entry?" onClose={() => !deleting && setConfirmDelete(null)}><p className="muted">The record for {prettyDate(confirmDelete.date)} will be removed. Export your records first if you need a backup.</p><div className="modal-actions"><button className="button secondary" onClick={() => setConfirmDelete(null)} disabled={deleting}>Keep entry</button><button className="button danger" onClick={removeEntry} disabled={deleting}>{deleting && <Loader2 size={16} className="spin" />} Remove entry</button></div></Modal>}
    {toast && <div className="toast" role="status"><Info size={18} /><span>{toast}</span><button aria-label="Dismiss notification" onClick={() => setToast('')}><X size={16} /></button></div>}
  </div>;
}

function ServiceHome({mode,onOpen}: {mode: Mode; onOpen: (service: ServiceSelection) => void}) {
  const [next,setNext] = useState<KitchenPlan | null>(null), [ready,setReady] = useState(false), [error,setError] = useState('');
  useEffect(() => {
    let current = true, generation = 0;
    async function refresh() {
      const seq = ++generation;
      try {
        const {plans} = await loadPlans(mode);
        const meals = plans.length ? await (mode === 'aws' ? awsMealRepository : localMealRepository).list() : [];
        const ordered = plans.filter(p => p.date >= today() && !meals.some(m => m.date === p.date && m.meal === p.meal))
          .sort((a,b) => a.date.localeCompare(b.date) || ['breakfast','lunch','dinner'].indexOf(a.meal) - ['breakfast','lunch','dinner'].indexOf(b.meal));
        if (current && generation === seq) { setNext(ordered[0] ?? null); setError(''); setReady(true); }
      } catch { if (current && generation === seq) { setError('Kitchen plans are unavailable.'); setReady(true); } }
    }
    void refresh();
    const changed = (e: StorageEvent) => { if (mode === 'local' && [null, PLAN_KEY, MEAL_STORAGE_KEY].includes(e.key)) void refresh(); };
    window.addEventListener('storage',changed);
    return () => { current = false; window.removeEventListener('storage',changed); };
  },[mode]);
  return <section className="kitchen-hero" aria-labelledby="planner-headline">
    <div className="hero-art" aria-hidden="true"><img src="/images/service-thali.webp" width="1320" height="880" alt="" fetchPriority="high"/></div>
    <div className="hero-copy">
      <div className="hero-label"><ChefHat size={16}/><span>{next ? 'Upcoming service' : 'Meal planner'}</span></div>
      <h2 id="planner-headline">{next ? <>{prettyDate(next.date)} <em>{next.meal} service.</em></> : <>Plan your <em>next service.</em></>}</h2>
      <p>{error || (!ready ? 'Loading your plan…' : next ? next.diners+' planned diners · '+next.approvedBy : mode === 'demo' ? 'Explore a sample lunch plan, from portions to prep.' : 'Set portions and prep quantities for your next meal.')}</p>
      {next && <ul className="prep-list">{next.dishes.map(d => <li key={d.name}>{d.name}<strong>{number(d.kg)} kg</strong></li>)}</ul>}
      <button className="button primary hero-button" onClick={() => onOpen(next ?? {date:mode === 'demo' ? '2026-10-15' : today(),meal:'lunch'})}>{next ? 'Open service' : 'Open meal planner'}<ArrowUpRight size={17}/></button>
    </div>
  </section>;
}

function Overview({ records, allRecords, mode, range, setRange, dateLabel, onNew, onEdit, onView }: { records: WasteRecord[]; allRecords: WasteRecord[]; mode: Mode; range: string; setRange: (value: string) => void; dateLabel: string; onNew: () => void; onView: (view: View) => void; onEdit: (record: WasteRecord) => void }) {
  const chartScroll = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const chart = chartScroll.current;
    if (chart) chart.scrollLeft = chart.scrollWidth;
  }, [range, dateLabel]);
  const summary = calculateSummary(records);
  const points = dailyWastePoints(records);
  const pointsByDate = new Map(points.map(point => [point.date, point]));
  const recordsByDate = new Map(records.map(record => [record.date, record]));
  const peak = Math.max(1,...points.map(p => p.wasteKg));
  const step = 10 ** Math.floor(Math.log10(peak));
  const max = Math.ceil(peak / step) * step;
  const days = range === 'all' ? points.flatMap((p,i) => {
    if (i && Date.parse(p.date) - Date.parse(points[i-1].date) > 86400000) return ['gap-'+p.date,p.date];
    return [p.date];
  }) : Array.from({length:Number(range)},(_,i) => {
    const end = new Date((allRecords[0]?.date ?? today())+'T12:00:00Z');
    end.setUTCDate(end.getUTCDate() - Number(range) + 1 + i);
    return end.toISOString().slice(0,10);
  });
  const openActions = records.filter(record => record.action && record.action.status !== 'completed').length;
  const recordedDays = range === 'all'
    ? `${points.length} ${points.length === 1 ? 'day' : 'days'} recorded`
    : `${points.length} of ${range} days recorded`;

  return <section className="waste-overview" aria-labelledby="waste-title">
    <header className="waste-heading">
      <h2 id="waste-title">Waste overview</h2>
      <label className="waste-period">
        <CalendarDays size={15} aria-hidden="true"/>
        <select value={range} aria-label="Time period" onChange={e => setRange(e.target.value)}>
          <option value="7">Latest 7 days</option>
          <option value="30">Latest 30 days</option>
          <option value="all">All records</option>
        </select>
        <ChevronDown size={13} aria-hidden="true"/>
      </label>
    </header>
    {records.length ? <>
      <div className="waste-stats">
        <div className="waste-stat-report">
          <Metric label="Reported waste" value={number(summary.totalKg)} unit="kg" icon="weight" detail={recordedDays}/>
          {points.length > 1 && <div className="stat-activity" aria-hidden="true">
            {days.slice(-7).map(date => {
              const point = pointsByDate.get(date);
              return <i key={date} title={point ? `${prettyDate(date)} · ${number(point.wasteKg)} kg` : 'No log'}
                style={{height: point ? (point.wasteKg / max * 100) + '%' : 0}}/>;
            })}
          </div>}
        </div>
        <Metric label="Waste per meal served" value={summary.gramsPerMeal == null ? '—' : number(summary.gramsPerMeal, 0)}
          unit={summary.gramsPerMeal == null ? '' : 'g / meal'} icon="users"
          detail={summary.gramsPerMeal == null ? 'Matching attendance needed' : 'Across comparable services'}/>
        <article className="metric card">
          <div className="metric-top"><span>Open follow-ups</span><span className="metric-icon"><Target size={18}/></span></div>
          <div className="metric-value">{number(openActions)}<span>{openActions === 1 ? 'action' : 'actions'}</span></div>
          <button className="ledger-link" onClick={() => onView('actions')}>View action plan <ArrowRight size={13}/></button>
        </article>
      </div>
      <div className="waste-details">
        <section className="ledger-panel waste-chart" aria-labelledby="trend-title">
          <header className="ledger-header">
            <div><h3 id="trend-title">Waste trend</h3><p>{dateLabel}</p></div>
            <span className="latest-key"><i/>Latest entry</span>
          </header>
          <div className="ledger-scroll" ref={chartScroll} role="region" tabIndex={0} aria-label="Daily reported waste in kilograms">
            <div className="ledger-plot" style={{minWidth: days.length * 39 + 27}}>
              <div className="ledger-gridlines" aria-hidden="true">{[max, max / 2, 0].map(tick =>
                <div key={tick}><span>{number(tick)}</span><i/></div>
              )}</div>
              <div className="ledger-bars">{days.map(date => {
                if (date.startsWith('gap-')) return <div className="ledger-column" key={date}><small>Gap in log</small></div>;
                const point = pointsByDate.get(date);
                const dailyEntry = point?.recordCount === 1 ? recordsByDate.get(date) : undefined;
                return <div key={date} className={'ledger-column' + (date === allRecords[0]?.date ? ' is-latest' : '')}>
                  {point ? <div className="ledger-bar" style={{height: (point.wasteKg / max * 100) + '%'}}>
                    <span>{number(point.wasteKg)}</span>
                  </div> : <span className="ledger-missing">No log</span>}
                  <small>{prettyDate(date)}</small>
                  {dailyEntry && <button className="chart-entry-button"
                    aria-label={`Inspect ${prettyDate(date, {day:'numeric', month:'long', year:'numeric'})}, ${number(dailyEntry.wasteKg)} kilograms`}
                    title={`View daily entry · ${prettyDate(date)}`} onClick={() => onEdit(dailyEntry)}/>}
                </div>;
              })}</div>
            </div>
          </div>
          <footer className="ledger-footer">
            <span><ChartNoAxesColumnIncreasing size={14}/>Daily average <strong>{number(summary.averageKg)} kg</strong></span>
            <button className="ledger-link" onClick={() => downloadRecords(records, mode === 'demo')}><ArrowDownToLine size={14}/>Export records</button>
          </footer>
        </section>
        <section className="ledger-panel ledger-recent" aria-labelledby="recent-title">
          <header className="ledger-header">
            <h3 id="recent-title">Recent entries</h3>
            <button className="ledger-link" onClick={() => onView('log')}>View daily log <ArrowRight size={13}/></button>
          </header>
          <ul>{allRecords.slice(0, 3).map(record => <li key={record.id}>
            <button className="entry-preview"
              aria-label={`Open entry for ${prettyDate(record.date, {day: 'numeric', month: 'short', year: 'numeric'})}, ${number(record.wasteKg)} kilograms`}
              aria-describedby={`recent-meals-${record.id}`} onClick={() => onEdit(record)}>
              <time dateTime={record.date}>
                <strong>{prettyDate(record.date, {day: 'numeric'})}</strong>
                <span>{prettyDate(record.date, {month: 'short'})}</span>
              </time>
              <span className="entry-snippet" id={`recent-meals-${record.id}`}>
                <strong>{record.menu.lunch || record.menu.dinner || record.menu.breakfast || record.menu.snacks || 'Menu not recorded'}</strong>
                <small>{record.coverage}</small>
              </span>
              <span className="entry-weight">{number(record.wasteKg)} <small>kg</small></span>
              <ChevronRight size={14} className="entry-chevron"/>
            </button>
          </li>)}</ul>
        </section>
      </div>
    </> : <section className="card"><Empty icon={<ClipboardList/>} title="No waste entries yet" text="Start with the weight reported by your mess." action="Add your first entry" onAction={onNew}/></section>}
  </section>;
}
