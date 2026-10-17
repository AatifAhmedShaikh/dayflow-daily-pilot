import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { supabase } from '@/integrations/supabase/client';
import { elapsedSeconds } from './planner-rules';
import { type Task } from './api';
export function useRunningTask() {return useQuery({queryKey:['running-task'],queryFn:async()=>{const {data,error}=await supabase.from('tasks').select('*').not('started_at','is',null).is('completed_at',null).maybeSingle();if(error)throw error;return data;}});}
export function useLiveActions() {
 const qc=useQueryClient();return useMutation({mutationFn:async({task,action}:{task:Task;action:'pause'|'resume'|'finish'})=>{
 const result=action==='finish'?await supabase.rpc('finish_live_task',{task_uuid:task.id}):await supabase.from('tasks').update(action==='pause'?{status:'paused',resumed_at:null,elapsed_seconds:elapsedSeconds(task)}:{status:'in_progress',resumed_at:new Date().toISOString()}).eq('id',task.id).select().single();if(result.error)throw result.error;return result.data;
 },onSuccess:()=>{['tasks','running-task','focus','goals','balance'].forEach(key=>qc.invalidateQueries({queryKey:[key]}));}});
}
