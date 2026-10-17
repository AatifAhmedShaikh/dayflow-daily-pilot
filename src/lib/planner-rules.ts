export const BUILTIN_KEYS = ['study','coding','career','fitness','family','friends','hobbies','rest','personal','meal','commute','other','work','reading','learning','chores','errands','health','self-care','creative','mindfulness','social'];
export function stepValue(value: number, delta: number, step: number, min = 0, max = Infinity) { return Math.min(max, Math.max(min, Math.round((value + delta * step) / step) * step)); }
export function effectiveGoals<T extends {week_start: string; category_key: string | null; category: string; archived: boolean}>(rows: T[], week: string): T[] {
 const latest = new Map<string,T>();
 for(const row of [...rows].filter(r=>r.week_start<=week).sort((a,b)=>a.week_start.localeCompare(b.week_start))) latest.set(row.category_key ?? row.category,row);
 return [...latest.values()].filter(r=>!r.archived);
}
export function elapsedSeconds(task: {elapsed_seconds: number; resumed_at: string | null}, now = Date.now()) { return task.elapsed_seconds + (task.resumed_at ? Math.max(0,Math.floor((now-Date.parse(task.resumed_at))/1000)) : 0); }
