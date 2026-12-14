import { ArrowUpRight, BookOpen } from 'lucide-react';
import { WEEKLY_MENU } from '../lib/menu';

export function MenuSource() {
  return <div className="menu-source">
    <span className="menu-source-icon"><BookOpen size={19} aria-hidden="true" /></span>
    <div className="menu-source-copy">
      <strong>Published weekly menu · {WEEKLY_MENU.foodCourt}</strong>
      <p>5–11 October 2026</p>
      <p>Check against what was actually served. Edit any substitutions.</p>
    </div>
    <a href={WEEKLY_MENU.sourceUrl} target="_blank" rel="noopener noreferrer">View source <ArrowUpRight size={16} aria-hidden="true" /></a>
  </div>;
}
