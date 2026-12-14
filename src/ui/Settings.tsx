import { useRef, useState, type FormEvent } from 'react';
import { ArrowDownToLine, ArrowRight, BookOpen, Camera, Check, CheckCircle2, ChevronDown, Cloud, Database, Laptop, Loader2, LogOut, Settings2, ShieldCheck, Users, Weight } from 'lucide-react';
import type { WasteRecord } from '../lib/domain';
import { checkAws, cloudConfigured, cloudDetails, completePassword, downloadRecords, isSignedIn, signIn, signOut } from '../lib/repository';
import type { Mode } from '../lib/presentation';

export function Settings({ mode, records, onMode, notify }: { mode: Mode; records: WasteRecord[]; onMode: (mode: Mode) => void; notify: (message: string) => void }) {
  const backupFile = useRef<HTMLInputElement>(null);
  async function backup(file?: File) {
    setBusy(true);
    try {
      const {createDeviceBackup,restoreDeviceBackup} = await import('../lib/deviceBackup');
      if (file) {
        await restoreDeviceBackup(file); window.dispatchEvent(new StorageEvent('storage',{key:null})); notify('Device backup restored.');
      } else {
        const url = URL.createObjectURL(await createDeviceBackup());
        const a = document.createElement('a'); a.href=url; a.download='messwise-device-backup.zip'; a.click(); setTimeout(() => URL.revokeObjectURL(url),1000);
      }
    } catch (e) {notify(e instanceof Error ? e.message : 'Backup operation failed.');}
    finally {setBusy(false); if (backupFile.current) backupFile.current.value='';}
  }
  const [email, setEmail] = useState(''); const [password, setPassword] = useState('');
  const [challenge, setChallenge] = useState<{ session: string; username: string } | null>(null);
  const [busy, setBusy] = useState(false); const [authError, setAuthError] = useState('');
  const [health, setHealth] = useState<{ service: string; requestId: string } | null>(null);
  const [authRefresh, setAuthRefresh] = useState(0); void authRefresh;
  async function login(e: FormEvent) {
    e.preventDefault(); setBusy(true); setAuthError('');
    try {
      if (challenge) { await completePassword(challenge, password); setChallenge(null); }
      else { const next = await signIn(email.trim(), password); if (next) { setChallenge(next); setPassword(''); return; } }
      setPassword(''); setAuthRefresh(x => x + 1); onMode('aws'); notify('Signed in. Your private AWS workspace is ready.');
    } catch (e) { setAuthError(e instanceof Error ? e.message : 'Sign-in failed.'); }
    finally { setBusy(false); }
  }
  async function testConnection() { setBusy(true); setAuthError(''); try { setHealth(await checkAws()); notify('AWS Lambda responded successfully.'); } catch (e) { setAuthError(e instanceof Error ? e.message : 'Connection failed.'); setAuthRefresh(x => x + 1); } finally { setBusy(false); } }
  return <div className="settings-grid">
    <section className="card settings-card" aria-labelledby="workspace-settings">
      <span className="settings-icon"><Database size={24} aria-hidden="true" /></span>
      <h2 id="workspace-settings">Your workspace</h2><p>Sample, device, and AWS workspaces each have their own records. Choose where you want to work.</p>
      <div className="storage-option" data-current={mode === 'local'}>
        <Laptop size={20} aria-hidden="true" /><div><strong>This device</strong><small>Browser storage · photos stay on this device</small></div>
        <button className="button secondary small" aria-current={mode === 'local' || undefined} onClick={() => onMode('local')}>{mode === 'local' ? <><Check size={16} aria-hidden="true" />Selected</> : <>Open<ArrowRight size={16} aria-hidden="true" /></>}</button>
      </div>
      <div className="storage-option" data-current={mode === 'demo'}>
        <BookOpen size={20} aria-hidden="true" /><div><strong>Sample workspace</strong><small>Fictional entries · explore the interface</small></div>
        <button className="button secondary small" aria-current={mode === 'demo' || undefined} onClick={() => onMode('demo')}>{mode === 'demo' ? <><Check size={16} aria-hidden="true" />Selected</> : <>Explore<ArrowRight size={16} aria-hidden="true" /></>}</button>
      </div>
      {mode === 'local' && <details className="extra-fields"><summary><Database size={16} aria-hidden="true" />Device backup<ChevronDown size={17} className="disclosure-chevron" aria-hidden="true" /></summary><p>Includes saved entries, plans, meal history, reviews and photos. Keep this file private.</p><div className="button-row"><button className="button secondary" disabled={busy} onClick={() => backup()}>Download backup</button><button className="button secondary" disabled={busy} onClick={() => backupFile.current?.click()}>Restore on empty device</button></div><input ref={backupFile} type="file" accept=".zip" hidden onChange={e => {const file=e.target.files?.[0]; if(file) void backup(file);}}/></details>}
      <details className="extra-fields"><summary><ArrowDownToLine size={16} aria-hidden="true" />Export daily records<ChevronDown size={17} className="disclosure-chevron" aria-hidden="true" /></summary><p>Export entries and photo references as JSON. Photo files are stored separately and are not included in the export.</p><button className="button secondary" onClick={() => downloadRecords(records, mode === 'demo')} disabled={!records.length}><ArrowDownToLine size={16} />Export {mode === 'demo' ? 'sample ' : ''}records</button><p className="quiet-note">Clearing browser site data removes device-only records and photos.</p></details>
    </section>
    <section className="card settings-card settings-cloud" aria-labelledby="aws-connection">
      <span className="settings-icon"><Cloud size={24} aria-hidden="true" /></span>
      <div className="settings-title"><h2 id="aws-connection">AWS connection</h2><span className={`status-pill ${cloudConfigured ? '' : 'amber'}`}>{cloudConfigured ? isSignedIn() ? 'Signed in' : 'Ready to sign in' : 'Not configured'}</span></div><p>Sign in to open your cloud workspace and any kitchen assigned to your account.</p>
      {!cloudConfigured ? <><div className="config-note"><Settings2 size={19} /><div><strong>The local app is ready to use.</strong><p>Your administrator can connect an AWS deployment using the included setup guide.</p></div></div><div className="service-tags"><span>Lambda</span><span>DynamoDB</span><span>S3</span><span>Cognito</span></div></> : isSignedIn() ? <>
        <div className="connection-detail"><span>Region</span><strong>{cloudDetails.region}</strong></div><div className="connection-detail"><span>API endpoint</span><code>{cloudDetails.apiUrl}</code></div>
        <div className="button-row"><button className="button primary" onClick={() => onMode('aws')}>Open AWS workspace <ArrowRight size={15} /></button><button className="button secondary" onClick={testConnection} disabled={busy}>{busy ? <Loader2 size={15} className="spin" /> : <ShieldCheck size={15} />}Test connection</button></div>
        {health && <div className="health-result"><CheckCircle2 size={18} /><div><strong>{health.service} responded</strong><small>Request ID: {health.requestId}</small></div></div>}
        <button className="text-button sign-out" onClick={() => { signOut(); setHealth(null); setAuthRefresh(x => x + 1); onMode('local'); notify('Signed out of AWS.'); }}><LogOut size={15} />Sign out</button>
      </> : <form onSubmit={login} className="login-form"><label>Email<input type="email" autoComplete="username" required value={email} disabled={Boolean(challenge)} onChange={e => setEmail(e.target.value)} placeholder="you@example.com" /></label><label>{challenge ? 'Choose a new password' : 'Password'}<input type="password" autoComplete={challenge ? 'new-password' : 'current-password'} required minLength={challenge ? 12 : undefined} value={password} onChange={e => setPassword(e.target.value)} /></label>{challenge && <p className="quiet-note">Use at least 12 characters, including upper and lower case letters and a number.</p>}<button className="button primary" disabled={busy}>{busy ? <Loader2 size={16} className="spin" /> : <ShieldCheck size={16} />}{challenge ? 'Set password & sign in' : 'Sign in to AWS workspace'}</button><p className="quiet-note">Use the account created by your workspace administrator.</p></form>}
      {authError && <p className="field-error" role="alert">{authError}</p>}
    </section>
    <details className="card principles-card"><summary><BookOpen size={19} aria-hidden="true" />Measurement guide<ChevronDown size={18} className="disclosure-chevron" aria-hidden="true" /></summary><div><p><Weight size={18} aria-hidden="true" /><span><strong>Keep the measurement’s scope.</strong> Record whether the number includes plate waste, kitchen waste, or both.</span></p><p><Users size={18} aria-hidden="true" /><span><strong>Match your denominator.</strong> Attendance must cover the same meals as the waste weight.</span></p><p><Camera size={18} aria-hidden="true" /><span><strong>Photos add context.</strong> A few plates are supporting observations of one meal.</span></p></div></details>
  </div>;
}
