import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { supabase } from '@/integrations/supabase/client';
import { currentUserId, CATEGORIES, type Category } from '@/lib/api';
import { BUILTIN_KEYS, categoryGroup, categoryName, type CategoryGroup } from '@/lib/planner-rules';
export { categoryName };
export const COLOURS = ['olive','amber','rose','sky','inksoft'] as const;
const GROUP_COLOUR: Record<CategoryGroup,string> = {work:'olive',body:'amber',people:'rose',rest:'sky',life:'sky',chores:'inksoft',custom:'olive'};
export type CategoryItem = {key:string;name:string;colour:string;icon:string|null;custom:boolean};
export function categoryPayload(key: string) { return { category: (CATEGORIES.includes(key as Category) ? key : 'personal') as Category, category_key:key }; }
const BUILTINS: CategoryItem[] = BUILTIN_KEYS.map(key=>({key,name:categoryName(key),colour:GROUP_COLOUR[categoryGroup(key)],icon:null,custom:false}));
export function useCategories() {
 // custom categories change rarely and a save refreshes them at once, so read them again after six hours
 const query=useQuery({queryKey:['categories'],staleTime:6*3600_000,queryFn:async()=>{const {data,error}=await supabase.from('custom_categories').select('*').order('name');if(error) throw error;return data;}});
 const items=[...(query.data??[]).map(c=>({key:`custom:${c.id}`,name:c.name,colour:c.colour,icon:c.icon,custom:true})),...BUILTINS];
 const fallback=BUILTINS.find(c=>c.key==='personal')!;
 return {...query,items,find:(key:string|null|undefined)=>items.find(c=>c.key===key)??fallback};
}
export function useCategoryMutations() {
 const qc=useQueryClient();const done=()=>{qc.invalidateQueries({queryKey:['categories']});qc.invalidateQueries({queryKey:['tasks']});qc.invalidateQueries({queryKey:['goals']});qc.invalidateQueries({queryKey:['suggestions']});};
 const save=useMutation({mutationFn:async(row:{id?:string|undefined;name:string;colour:string;icon:string|null})=>{const uid=await currentUserId();const {id,...patch}=row;const result=id?await supabase.from('custom_categories').update(patch).eq('id',id).select().single():await supabase.from('custom_categories').insert({...patch,user_id:uid}).select().single();if(result.error)throw new Error(result.error.code==='23505'?'You already have a category with that name.':result.error.message);return result.data;},onSuccess:done});
 const remove=useMutation({mutationFn:async(id:string)=>{const {error}=await supabase.rpc('delete_custom_category',{category_uuid:id});if(error)throw error;},onSuccess:done});
 return {save,remove};
}
