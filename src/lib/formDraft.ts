import { useEffect, useRef, useState } from 'react';
import { draftAccount } from './repository';
import type { Mode } from './presentation';

export function draftKey(mode: Mode, form: string) {
  const owner = mode === 'aws' ? draftAccount() : mode === 'local' ? 'device' : null;
  return owner ? 'messwise.draft.'+mode+'.'+owner+'.'+form : null;
}
export function useFormDraft<T>(key: string | null, defaults: T) {
  const [draft,setDraft] = useState<T>(() => {
    try { return key ? JSON.parse(sessionStorage.getItem(key) ?? 'null') ?? defaults : defaults; } catch { return defaults; }
  });
  const cleared = useRef(false);
  useEffect(() => {
    if (key && !cleared.current) { try {sessionStorage.setItem(key,JSON.stringify(draft));} catch { /* Storage may be blocked. */ } }
  },[key,draft]);
  function discard() {cleared.current=true; if (key) {try {sessionStorage.removeItem(key);} catch { /* Storage unavailable. */ }}}
  function field<K extends keyof T>(name: K) {
    return [draft[name], (value: T[K] | ((old: T[K]) => T[K])) => setDraft(old => ({...old,[name]:typeof value === 'function' ? (value as (old: T[K]) => T[K])(old[name]) : value}))] as const;
  }
  return {draft,field,discard};
}
