import { useEffect, useState } from 'react';
import { Play } from 'lucide-react';
import { toast } from 'sonner';
import { DFButton } from './Button';
import { Sheet } from './Sheet';
import { CategoryPicker } from './Categories';
import { useBlocks, useTaskMutations, useUi } from '@/lib/api';
import { zoneShift } from '@/lib/modes';
import { useLiveActions, useRunningTask } from '@/lib/live-tasks';
import { categoryPayload } from '@/lib/categories';
import { elapsedSeconds } from '@/lib/planner-rules';
import { blocksForDate } from '@/lib/scheduler';
import { fmtTime, isoDate, nowMinutes, fromMinutes, toMinutes } from '@/lib/time';
const PRESETS=[{title:'Study session',key:'study',minutes:''},{title:'Workout',key:'fitness',minutes:'45'},{title:'Reading',key:'reading',minutes:'30'},{title:'Break',key:'rest',minutes:'15'}];
const LENGTHS=['15','25','45','60',''];
const clock=(s:number)=>`${Math.floor(s/3600).toString().padStart(2,'0')}:${Math.floor(s/60%60).toString().padStart(2,'0')}:${(s%60).toString().padStart(2,'0')}`;
export function RunningTaskCard() {
 const task=useRunningTask();const actions=useLiveActions();const [now,setNow]=useState(0);
 useEffect(()=>{setNow(Date.now());const id=setInterval(()=>setNow(Date.now()),1000);return()=>clearInterval(id);},[]);
 const t=task.data;if(!t)return null;const seconds=elapsedSeconds(t,now||Date.now());
 const over=t.end_time&&t.status==='in_progress'&&nowMinutes()>=toMinutes(t.end_time);
 // one slim line on every page, so a running task never pushes the page down
 return <section aria-label="Running task" className="mb-5 flex items-center gap-2.5 rounded-2xl border border-olive/30 bg-olive/8 py-2 pl-3.5 pr-2"><span className={`size-2.5 shrink-0 rounded-full ${t.status==='paused'?'bg-inksoft':'animate-pulse bg-olive'}`} aria-hidden/><span className="min-w-0 flex-1"><span className="block truncate text-body-sm font-bold leading-tight">{t.title}</span><span className="block text-caption leading-tight text-inksoft"><span aria-label="Elapsed time" className="tnum font-semibold text-ink">{clock(seconds)}</span>{t.status==='paused'?' · paused':t.end_time?<span className={over?'text-rose':''}> · {over?'over':'until'} {fmtTime(t.end_time)}</span>:null}</span></span><DFButton size="sm" variant="quiet" className="h-8 px-3" disabled={actions.isPending} onClick={()=>actions.mutate({task:t,action:t.status==='paused'?'resume':'pause'},{onError:e=>toast.error(e.message)})}>{t.status==='paused'?'Resume':'Pause'}</DFButton><DFButton size="sm" className="h-8 px-3" disabled={actions.isPending} onClick={()=>actions.mutate({task:t,action:'finish'},{onSuccess:()=>toast.success(`Finished: ${Math.max(1,Math.round(seconds/60))} min logged.`),onError:e=>toast.error(e.message)})}>Finish</DFButton></section>;
}
export function StartNowButton({compact=false}:{compact?:boolean}) {
 const [open,setOpen]=useState(false);const [title,setTitle]=useState('');const [category,setCategory]=useState('personal');const [duration,setDuration]=useState('');const [warning,setWarning]=useState(false);
 const running=useRunningTask();const tasks=useTaskMutations();const blocks=useBlocks();const {ui}=useUi();
 function start(confirmed=false) {
 const date=isoDate();const start=nowMinutes();const length=duration?Number(duration):null;
 const conflict=blocksForDate(blocks.data??[],date,zoneShift(ui,date)).some(b=>start<toMinutes(b.end_time)&&(length?start+length:24*60)>toMinutes(b.start_time));
 if(conflict&&!confirmed){setWarning(true);return;}
 const stamp=new Date().toISOString();tasks.create.mutate({title:title.trim(),date,start_time:fromMinutes(start),end_time:length?fromMinutes(Math.min(1439,start+length)):null,...categoryPayload(category),status:'in_progress',started_at:stamp,resumed_at:stamp},{onSuccess:()=>{setOpen(false);setTitle('');setDuration('');setWarning(false);},onError:e=>toast.error(e.message)});
 }
 return <><DFButton size={compact?'sm':'md'} variant={compact?'outline':'olive'} className={compact?'max-sm:px-3 min-[900px]:h-10':''} disabled={!!running.data} title={running.data?`${running.data.title} is running`:undefined} onClick={()=>{setOpen(true);setWarning(false);}}><Play size={15} className={compact?'text-olive':''} aria-hidden/>{compact?<><span className="sm:hidden">Start</span><span className="max-sm:hidden">Start now</span></>:'Start now'}</DFButton><Sheet open={open} onClose={()=>setOpen(false)} size="sm" title="Start now" description="No planning needed. It goes on today's timeline and the time is logged when you finish."><form onSubmit={e=>{e.preventDefault();start(warning);}}><div className="flex flex-wrap gap-2">{PRESETS.map(p=><DFButton key={p.title} size="sm" variant={title===p.title?'solid':'quiet'} onClick={()=>{setTitle(p.title);setCategory(p.key);setDuration(p.minutes);}}>{p.title}</DFButton>)}</div><label className="mt-4 block text-body-sm">What are you doing?<input autoFocus required value={title} onChange={e=>setTitle(e.target.value)} placeholder="Problem set 4" className="mt-1 h-11 w-full rounded-lg border border-line bg-paper px-3"/></label><div className="mt-4"><CategoryPicker value={category} onChange={setCategory}/></div><fieldset className="mt-4"><legend className="text-body-sm">For how long?</legend><div className="mt-2 flex flex-wrap gap-2">{LENGTHS.map(m=><DFButton key={m||'open'} size="sm" variant={duration===m?'solid':'quiet'} aria-pressed={duration===m} onClick={()=>setDuration(m)}>{m?`${m} min`:'Open-ended'}</DFButton>)}<input type="number" min={1} max={720} value={LENGTHS.includes(duration)?'':duration} onChange={e=>setDuration(e.target.value)} placeholder="Other" aria-label="Other length in minutes" className="h-9 w-20 rounded-lg border border-line bg-paper px-2 text-meta"/></div></fieldset>{warning&&<p role="alert" className="mt-3 text-body-sm text-rose">This overlaps something fixed in your timetable. Start anyway?</p>}<div className="mt-5 flex gap-2"><DFButton type="submit" className="flex-1" disabled={!title.trim()||tasks.create.isPending}>{warning?'Start anyway':'Start'}</DFButton><DFButton variant="quiet" onClick={()=>setOpen(false)}>Cancel</DFButton></div></form></Sheet></>;
}
