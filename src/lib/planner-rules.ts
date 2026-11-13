export const CATEGORY_GROUPS = {
  work: ['study','coding','career','work','reading','learning','revision','project','admin'],
  body: ['fitness','sports','health'],
  people: ['family','friends','social','caring','volunteering'],
  rest: ['rest','self-care','mindfulness','spiritual'],
  life: ['hobbies','creative','music','gaming','cooking','pets','travel'],
  chores: ['meal','commute','chores','errands','shopping','finance','personal','other'],
} as const;
export type CategoryGroup = keyof typeof CATEGORY_GROUPS | 'custom';
export const BUILTIN_KEYS: string[] = Object.values(CATEGORY_GROUPS).flat();
export function categoryGroup(key: string | null | undefined): CategoryGroup {
 for (const [group, keys] of Object.entries(CATEGORY_GROUPS)) if ((keys as readonly string[]).includes(key ?? '')) return group as CategoryGroup;
 return 'custom';
}
const NAMES: Record<string,string> = {'self-care':'Self-care','caring':'Caring for someone'};
export function categoryName(key: string) { return NAMES[key] ?? (key ? key[0]!.toUpperCase()+key.slice(1) : key); }
export function stepValue(value: number, delta: number, step: number, min = 0, max = Infinity) { return Math.min(max, Math.max(min, Math.round((value + delta * step) / step) * step)); }
// each intention keeps the place it was first added in, so editing one never reshuffles the list
export function effectiveGoals<T extends {week_start: string; category_key: string | null; category: string; archived: boolean; created_at?: string}>(rows: T[], week: string): T[] {
 const latest = new Map<string,T>();
 for(const row of [...rows].filter(r=>r.week_start<=week).sort((a,b)=>a.week_start.localeCompare(b.week_start)||(a.created_at??'').localeCompare(b.created_at??''))) latest.set(row.category_key ?? row.category,row);
 return [...latest.values()].filter(r=>!r.archived);
}
export function elapsedSeconds(task: {elapsed_seconds: number; resumed_at: string | null}, now = Date.now()) { return task.elapsed_seconds + (task.resumed_at ? Math.max(0,Math.floor((now-Date.parse(task.resumed_at))/1000)) : 0); }

/** "office_hours" -> "Office hours", "exam" -> "Exam": for anything shown from a stored key */
export const typeLabel = (key: string) =>
  key ? key[0]!.toUpperCase() + key.slice(1).replace(/_/g, " ") : key;
