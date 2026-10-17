import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { supabase } from '@/integrations/supabase/client';
import { currentUserId, CATEGORIES, type Category } from '@/lib/api';
import { BUILTIN_KEYS } from '@/lib/planner-rules';
export const COLOURS = ['olive','amber','rose','sky','inksoft'] as const;
export function categoryPayload(key: string) { return { category: (CATEGORIES.includes(key as Category) ? key : 'personal') as Category, category_key:key }; }
export function useCategories() {
 const query=useQuery({queryKey:['categories'],queryFn:async()=>{const {data,error}=await supabase.from('custom_categories').select('*').order('name');if(error) throw error;return data;}});
 const builtins=BUILTIN_KEYS.map((key,i)=>({key,name:key==='self-care'?'Self-care':key[0].toUpperCase()+key.slice(1),colour:COLOURS[i%COLOURS.length],icon:null as string|null}));
 const items=[...builtins,...(query.data??[]).map(c=>({key:`custom:${c.id}`,name:c.name,colour:c.colour,icon:c.icon}))];
 return {...query,items,find:(key:string|null|undefined)=>items.find(c=>c.key===key)??builtins.find(c=>c.key==='personal')??builtins[0]};
}
export function useCategoryMutations() {
 const qc=useQueryClient();const done=()=>{qc.invalidateQueries({queryKey:['categories']});qc.invalidateQueries({queryKey:['tasks']});qc.invalidateQueries({queryKey:['goals']});qc.invalidateQueries({queryKey:['suggestions']});};
 const save=useMutation({mutationFn:async(row:{id?:string;name:string;colour:string;icon:string|null})=>{const uid=await currentUserId();const {id,...patch}=row;const result=id?await supabase.from('custom_categories').update(patch).eq('id',id).select().single():await supabase.from('custom_categories').insert({...patch,user_id:uid}).select().single();if(result.error)throw result.error;return result.data;},onSuccess:done});
 const remove=useMutation({mutationFn:async(id:string)=>{const {error}=await supabase.rpc('delete_custom_category',{category_uuid:id});if(error)throw error;},onSuccess:done});
 return {save,remove};
}
