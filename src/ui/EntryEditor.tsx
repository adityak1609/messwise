import { useRef, useState, type FormEvent } from 'react';
import { ArrowRight, Camera, Check, ChevronDown, ImagePlus, Info, ListChecks, Loader2, Scale, ShieldCheck, Trash2, Upload, Utensils, X } from 'lucide-react';
import { validRecord, type Photo, type WasteRecord, type WasteScope } from '../lib/domain';
import { localRepository } from '../lib/localRepository';
import {draftKey,useFormDraft} from '../lib/formDraft';
import type { Repository } from '../lib/repository';
import { scopeLabels, statuses, today } from '../lib/presentation';
import { dailyMenu, MENU_MEALS, normalizeMenu, publishedMenu, type MenuMeal } from '../lib/menu';
import { MenuSource } from './MenuSource';
import { Modal } from './Modal';

const coverages = ['All meals', 'Breakfast', 'Lunch', 'Snacks', 'Dinner', 'Not confirmed'];
export function EntryEditor({ record, readOnly, repo, onClose, onSave, onDelete, onNew }: { record: WasteRecord | null; readOnly: boolean; repo: Repository; onClose: () => void; onSave: (record: WasteRecord) => Promise<void>; onDelete: (record: WasteRecord) => void; onNew: () => void }) {
  const [storageKey] = useState(() => readOnly ? null : draftKey(repo === localRepository ? 'local' : 'aws','daily.'+(record?.id ?? 'new')));
  const {draft,field,discard} = useFormDraft(storageKey,{
    entryId:record?.id ?? crypto.randomUUID(), base:record, date:record?.date ?? today(), weight:record ? String(record.wasteKg) : '',
    scope:record?.scope ?? 'unknown' as WasteScope, coverage:record?.coverage ?? 'Not confirmed',
    menu:record ? normalizeMenu(record.menu) : dailyMenu(today()), edited:record ? [...MENU_MEALS] : [] as MenuMeal[],
    attendance:record?.attendance ? String(record.attendance) : '', notes:record?.notes ?? '',photos:record?.photos ?? [] as Photo[],
    action:record?.action?.text ?? '',owner:record?.action?.owner ?? '',reviewDate:record?.action?.reviewDate ?? '',measure:record?.action?.measure ?? '',
    actionStatus:record?.action?.status ?? 'planned',actionNotes:record?.action?.notes ?? '',
  });
  const entryId = draft.entryId;
  const [date,setDate] = field('date'), [weight,setWeight] = field('weight'), [scope,setScope] = field('scope'), [coverage,setCoverage] = field('coverage');
  const [menu,setMenu] = field('menu'), [editedMeals,setEditedMeals] = field('edited'), [attendance,setAttendance] = field('attendance');
  const [notes,setNotes] = field('notes'), [photos,setPhotos] = field('photos'), [action,setAction] = field('action'), [owner,setOwner] = field('owner');
  const [reviewDate,setReviewDate] = field('reviewDate'), [measure,setMeasure] = field('measure'), [actionStatus,setActionStatus] = field('actionStatus'), [actionNotes,setActionNotes] = field('actionNotes');
  const [pending, setPending] = useState<{ id: string; file: File; kind: Photo['kind'] }[]>([]);
  const [photoKind, setPhotoKind] = useState<Photo['kind']>('board');
  const [conflict,setConflict] = useState<{merged:WasteRecord; fields:string[]} | null>(null);
  const [error, setError] = useState(''); const [busy, setBusy] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  function changeDate(next: string) {
    const imported = dailyMenu(next);
    setMenu(current => Object.fromEntries(MENU_MEALS.map(meal => [meal, editedMeals.includes(meal) ? current[meal] : imported[meal]])) as typeof menu);
    setDate(next);
  }
  function addFiles(files: FileList | null) {
    if (!files) return;
    const added = Array.from(files);
    if (photos.length + pending.length + added.length > 6) { setError('Attach up to 6 photos per daily entry.'); return; }
    if (added.some(file => !['image/jpeg', 'image/png', 'image/webp'].includes(file.type) || file.size > 5 * 1024 * 1024 || file.size === 0)) { setError('Use JPEG, PNG, or WebP photos up to 5 MB each.'); return; }
    setError(''); setPending([...pending, ...added.map(file => ({ id: crypto.randomUUID(), file, kind: photoKind }))]);
    if (fileRef.current) fileRef.current.value = '';
  }
  async function submit(event: FormEvent) {
    event.preventDefault(); if (readOnly || busy) return; setError('');
    const now = new Date().toISOString();
    const value: WasteRecord = { version: draft.base?.version, id: entryId, date, wasteKg: Number(weight), scope, coverage: coverage.trim(), menu: { breakfast: menu.breakfast.trim(), lunch: menu.lunch.trim(), dinner: menu.dinner.trim(), ...(menu.snacks.trim() ? { snacks: menu.snacks.trim() } : {}) }, ...(attendance ? { attendance: Number(attendance) } : {}), notes: notes.trim(), photos, ...(action.trim() ? { action: { text: action.trim(), status: actionStatus, notes: actionNotes.trim(), ...(owner.trim() && { owner: owner.trim() }), ...(reviewDate && {reviewDate}), ...(measure.trim() && {measure: measure.trim()}) } } : {}), createdAt: record?.createdAt || now, updatedAt: now };
    const validation = validRecord(value); if (validation) { setError(validation); return; }
    setBusy(true);
    try {
      const attached = [...photos];
      for (const item of pending) { attached.push(await repo.putPhoto(item.file, item.kind)); setPhotos([...attached]); setPending(items => items.filter(i => i.id !== item.id)); }
      const changed = {...value,photos:attached};
      try { await onSave(changed); discard(); }
      catch (e) {
        if (!draft.base || !(e instanceof Error) || !/changed|reload/i.test(e.message)) throw e;
        const latest = (await repo.list()).find(r => r.id === entryId);
        if (!latest) throw new Error('This entry was removed. Your draft is still available.');
        const merged = {...latest}, fields:string[] = [];
        for (const key of ['date','wasteKg','coverage','scope','menu','attendance','notes','photos','action'] as const) {
          if (JSON.stringify(changed[key]) === JSON.stringify(draft.base[key])) continue;
          if (JSON.stringify(latest[key]) !== JSON.stringify(draft.base[key]) && JSON.stringify(latest[key]) !== JSON.stringify(changed[key])) fields.push(key);
          Object.assign(merged,{[key]:changed[key]});
        }
        setConflict({merged,fields});
      }
    } catch (e) { setError(e instanceof Error ? e.message : 'Could not save this entry. Try again.'); }
    finally { setBusy(false); }
  }
  async function applyEdit() {
    if (!conflict) return;
    setBusy(true);
    try {await onSave({...conflict.merged,updatedAt:new Date().toISOString()}); discard();}
    catch(e) {setError(e instanceof Error ? e.message : 'Reload to retry.'); setConflict(null);}
    finally {setBusy(false);}
  }
  return <Modal wide title={readOnly ? 'Explore a sample entry' : record ? 'Edit daily entry' : 'Add a daily entry'} onClose={() => { if (!busy) onClose(); }}><form onSubmit={submit}><div className="editor-body">
    {readOnly ? <div className="info-strip"><Info size={17} /><p>This record is fictional. Start your own log with the number published by your mess.</p></div> : <p className="form-intro">Start with the published weight. Add only the context you know.</p>}
    <fieldset disabled={readOnly || busy || !!conflict}>
      <div className="form-section-title"><Scale size={18} aria-hidden="true" /><h3>Daily measurement</h3><small>Required</small></div>
      <div className="form-grid">
        <label>Date<input type="date" required value={date} onChange={e => changeDate(e.target.value)} /></label>
        <label>Published waste weight (kg)<input type="number" min="0" max="100000" step="0.001" required value={weight} onChange={e => setWeight(e.target.value)} placeholder="e.g. 24.5" /></label>
        <label>What does it include?<select value={scope} onChange={e => setScope(e.target.value as WasteScope)}>{Object.entries(scopeLabels).map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select></label>
        <label>Meals covered<select value={coverages.includes(coverage) ? coverage : 'custom'} onChange={e => setCoverage(e.target.value === 'custom' ? '' : e.target.value)}>{coverages.map(item => <option key={item}>{item}</option>)}<option value="custom">Other coverage</option></select></label>
      </div>
      {!coverages.includes(coverage) && <label className="full-label">Describe the covered meals<input required maxLength={100} value={coverage} onChange={e => setCoverage(e.target.value)} placeholder="e.g. Breakfast and lunch" /></label>}
      <details className="extra-fields" open={readOnly || undefined}><summary><Utensils size={17} aria-hidden="true" />Menu and attendance<ChevronDown size={18} className="disclosure-chevron" aria-hidden="true" /></summary>
      {!readOnly && (publishedMenu(date) ? <><MenuSource /><button type="button" className="button secondary small menu-fill" onClick={() => { setMenu(dailyMenu(date)); setEditedMeals([]); }}>Use published menu</button><p className="input-note">Replaces the menu fields below. Your edits stay when you change the date.</p></> : <p className="input-note menu-missing">No published menu saved for this date. Enter the meals you know.</p>)}
      <div className="menu-fields">{MENU_MEALS.map(meal => <label key={meal}><span className="meal-label">{meal[0].toUpperCase() + meal.slice(1)}</span><textarea rows={2} maxLength={1000} placeholder={meal === 'breakfast' ? 'e.g. Poha, tea, banana' : meal === 'lunch' ? 'e.g. Rice, dal, mixed vegetables' : meal === 'snacks' ? 'e.g. Pakoda, tea' : 'e.g. Roti, paneer, rice'} value={menu[meal]} onChange={e => { setMenu({ ...menu, [meal]: e.target.value }); setEditedMeals(items => [...new Set([...items, meal])]); }} /></label>)}</div>
      <label className="full-label">Meals served across this record’s covered meals<input type="number" min="1" max="1000000" step="1" placeholder="Leave blank if unavailable" value={attendance} onChange={e => setAttendance(e.target.value)} /><span className="input-note">Use the count served across the meals covered above.</span></label>
      <label className="full-label">Observation or measurement note<textarea rows={2} maxLength={3000} placeholder="e.g. The board includes all three meals; kitchen waste coverage is unconfirmed." value={notes} onChange={e => setNotes(e.target.value)} /></label>
      </details><details className="extra-fields" open={photos.length > 0 || undefined}><summary><Camera size={17} aria-hidden="true" />Photos<ChevronDown size={18} className="disclosure-chevron" aria-hidden="true" /></summary>
      <div className="upload-controls"><select value={photoKind} aria-label="New photo type" onChange={e => setPhotoKind(e.target.value as Photo['kind'])}><option value="board">Waste-board photo</option><option value="plate">Plate observation</option></select><button type="button" className="button secondary" onClick={() => fileRef.current?.click()}><ImagePlus size={16} />Choose photos</button><input type="file" ref={fileRef} accept="image/jpeg,image/png,image/webp" multiple hidden onChange={e => addFiles(e.target.files)} /></div>
      <p className="input-note">Up to 6 images, 5 MB each. Save the entry to keep selected files.</p>
      {(photos.length > 0 || pending.length > 0) && <div className="attachments">
        {photos.map(photo => <div className="attachment" key={photo.id}><Camera size={16} /><span>{photo.name}<small>{photo.kind === 'board' ? 'Waste board' : 'Plate observation'} · saved</small></span><button type="button" className="icon-button" aria-label={`Remove ${photo.name}`} onClick={() => setPhotos(photos.filter(p => p.id !== photo.id))}><X size={15} /></button></div>)}
        {pending.map(item => <div className="attachment" key={item.id}><Upload size={16} /><span>{item.file.name}<small>{item.kind === 'board' ? 'Waste board' : 'Plate observation'} · ready to save</small></span><button type="button" className="icon-button" aria-label={`Remove ${item.file.name}`} onClick={() => setPending(pending.filter(p => p.id !== item.id))}><X size={15} /></button></div>)}
      </div>}
      </details><details className="extra-fields" open={!!record?.action || undefined}><summary><ListChecks size={17} aria-hidden="true" />Follow-up action<ChevronDown size={18} className="disclosure-chevron" aria-hidden="true" /></summary>
      <label>Action agreed with the mess team<input maxLength={1000} placeholder="e.g. Ask students about a smaller initial rice portion." value={action} onChange={e => setAction(e.target.value)} /></label>
      {action && <div className="action-form-extra"><label>Status<select value={actionStatus} onChange={e => setActionStatus(e.target.value as NonNullable<WasteRecord['action']>['status'])}>{Object.entries(statuses).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label><label>Owner<input maxLength={80} value={owner} onChange={e => setOwner(e.target.value)} /></label><label>Review date<input type="date" value={reviewDate} onChange={e => setReviewDate(e.target.value)} /></label><label>How will you measure it?<input maxLength={200} value={measure} onChange={e => setMeasure(e.target.value)} placeholder="e.g. Unserved rice per 100 diners and stockouts" /></label><label>Follow-up note<textarea rows={2} maxLength={2000} placeholder="What did the team try or observe?" value={actionNotes} onChange={e => setActionNotes(e.target.value)} /></label></div>}
      </details>
    </fieldset>
    {conflict && <div role="alert" className="info-strip"><div><strong>This entry changed while you were editing.</strong><p>{conflict.fields.length ? 'Use your values for '+conflict.fields.join(', ')+'? Other saved changes will be kept.' : 'Your edits can be combined with the saved entry.'}</p><button type="button" className="button secondary" disabled={busy} onClick={applyEdit}>Apply my edits</button></div></div>}
    {error && <p className="field-error" role="alert"><Info size={16} />{error}</p>}
  </div><div className="editor-footer">
    {record && !readOnly ? <button type="button" className="text-button delete-link" disabled={busy} onClick={() => onDelete(record)}><Trash2 size={15} />Remove entry</button> : <span className="editor-footer-note"><ShieldCheck size={14} />{readOnly ? 'Clearly labelled sample data' : repo === localRepository ? 'Saved on this device' : 'Cloud entry · draft kept in this tab'}</span>}
    <div><button type="button" className="button secondary" disabled={busy} onClick={() => {discard(); onClose();}}>{readOnly ? 'Close' : 'Discard draft'}</button>{readOnly ? <button type="button" className="button primary" onClick={onNew}>Start my log <ArrowRight size={15} /></button> : <button type="submit" className="button primary" disabled={busy || !!conflict}>{busy ? <Loader2 className="spin" size={16} /> : <Check size={16} />}{busy ? 'Saving…' : 'Save daily entry'}</button>}</div>
  </div></form></Modal>;
}
