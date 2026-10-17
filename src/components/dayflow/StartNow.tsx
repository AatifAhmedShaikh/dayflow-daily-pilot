import { useEffect, useState } from 'react';
import { Play } from 'lucide-react';
import { toast } from 'sonner';
import { DFButton } from './Button';
import { CategoryLabel, CategoryPicker } from './Categories';
import { useBlocks, useTaskMutations } from '@/lib/api';
import { useLiveActions, useRunningTask } from '@/lib/live-tasks';
import { categoryPayload } from '@/lib/categories';
import { elapsedSeconds } from '@/lib/planner-rules';
import { blocksForDate } from '@/lib/scheduler';
import { isoDate, nowMinutes, fromMinutes, toMinutes } from '@/lib/time';
export function RunningTaskCard() {
 const task=useRunningTask();const actions=useLiveActions();const [now,setNow]=useState(0);
 useEffect(()=>{setNow(Date.now());const id=setInterval(()=>setNow(Date.now()),1000);return()=>clearInterval(id);},[]);
 const t=task.data;if(!t)return null;const seconds=elapsedSeconds(t,now||Date.now());
 return <section aria-label="Running task" className="rounded-2xl border-2 border-ink bg-olive/8 p-5"><p className="text-[11px] font-bold uppercase text-olive">Right now</p><h2 className="mt-2 text-[20px] font-extrabold">{t.title}</h2><div className="mt-2 flex flex-wrap items-center gap-3 text-[14px]"><CategoryLabel categoryKey={t.category_key??t.category}/><span aria-label="Elapsed time" className="tnum">{Math.floor(seconds/3600).toString().padStart(2,'0')}:{Math.floor(seconds/60%60).toString().padStart(2,'0')}:{(seconds%60).toString().padStart(2,'0')}</span>{t.status==='paused'&&<span>Paused</span>}</div><div className="mt-3 flex gap-2"><DFButton size="sm" variant="outline" disabled={actions.isPending} onClick={()=>actions.mutate({task:t,action:t.status==='paused'?'resume':'pause'},{onError:e=>toast.error(e.message)})}>{t.status==='paused'?'Resume':'Pause'}</DFButton><DFButton size="sm" disabled={actions.isPending} onClick={()=>actions.mutate({task:t,action:'finish'},{onSuccess:()=>toast.success('Finished and logged.'),onError:e=>toast.error(e.message)})}>Finish</DFButton></div></section>;
}
export function StartNowButton({compact=false}:{compact?:boolean}) {
 const [open,setOpen]=useState(false);const [title,setTitle]=useState('');const [category,setCategory]=useState('personal');const [duration,setDuration]=useState('');const [warning,setWarning]=useState(false);
 const running=useRunningTask();const tasks=useTaskMutations();const blocks=useBlocks();
 function start(confirmed=false) {
 const date=isoDate();const start=nowMinutes();const length=duration?Number(duration):null;
 const conflict=blocksForDate(blocks.data??[],date).some(b=>start<toMinutes(b.end_time)&&(length?start+length:24*60)>toMinutes(b.start_time));
 if(conflict&&!confirmed){setWarning(true);return;}
 const stamp=new Date().toISOString();tasks.create.mutate({title:title.trim(),date,start_time:fromMinutes(start),end_time:length?fromMinutes(Math.min(1439,start+length)):null,...categoryPayload(category),status:'in_progress',started_at:stamp,resumed_at:stamp},{onSuccess:()=>{setOpen(false);setTitle('');setWarning(false);},onError:e=>toast.error(e.message)});
 }
 return <><DFButton size={compact?'sm':'md'} variant="olive" disabled={!!running.data} onClick={()=>{setOpen(true);setWarning(false);}}><Play size={15}/>Start now</DFButton>{open&&<div className="fixed inset-0 z-50 flex items-center justify-center bg-ink/30 p-4" role="dialog" aria-modal="true" aria-label="Start now"><form className="w-full max-w-md rounded-2xl border-2 border-ink bg-cream p-5" onSubmit={e=>{e.preventDefault();start(warning);}}><h2 className="text-[22px] font-extrabold">Start now</h2><label className="mt-4 block text-[14px]">What are you doing?<input autoFocus required value={title} onChange={e=>setTitle(e.target.value)} className="mt-1 h-11 w-full rounded-lg border border-line bg-paper px-3"/></label><div className="mt-4"><CategoryPicker value={category} onChange={setCategory}/></div><label className="mt-4 block text-[14px]">Duration (optional, minutes)<input type="number" min={1} max={1440} value={duration} onChange={e=>setDuration(e.target.value)} placeholder="Open-ended" className="mt-1 h-11 w-full rounded-lg border border-line bg-paper px-3"/></label>{warning&&<p role="alert" className="mt-3 text-[14px] text-rose">This overlaps a fixed class. Start anyway?</p>}<div className="mt-5 flex gap-2"><DFButton type="submit" disabled={!title.trim()||tasks.create.isPending}>{warning?'Start anyway':'Start'}</DFButton><DFButton variant="quiet" onClick={()=>setOpen(false)}>Cancel</DFButton></div></form></div>}</>;
}
