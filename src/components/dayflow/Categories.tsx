import { useState } from 'react';
import { BookOpen, Briefcase, Heart, Palette, Leaf } from 'lucide-react';
import { DFButton } from './Button';
import { COLOURS, categoryName, useCategories, useCategoryMutations } from '@/lib/categories';
import { toast } from 'sonner';
import { useQueryClient } from '@tanstack/react-query';
import { useProfile } from '@/lib/api';
import { removeWithUndo } from '@/lib/undo';
const icons={book:BookOpen,work:Briefcase,heart:Heart,creative:Palette,leaf:Leaf};
export function CategoryLabel({categoryKey}:{categoryKey:string|null|undefined}) {
 const cats=useCategories();const item=cats.find(categoryKey);if(!item)return null;
 const Icon=item.icon ? icons[item.icon as keyof typeof icons] : null;
 return <span className="inline-flex min-w-0 items-center gap-1.5"><span className="category-dot" data-colour={item.colour}/>{Icon&&<Icon size={12}/>}<span className="truncate">{item.name}</span></span>;
}
export function CategoryPicker({value,onChange,name='category',allowed,className='h-10 rounded-lg px-2 text-[14px]'}:{value:string;onChange:(key:string)=>void;name?:string;allowed?:string[];className?:string}) {
 const cats=useCategories();const [creating,setCreating]=useState(false);const profile=useProfile();
 // your own categories and the priorities you picked come first, so there's no scrolling past 30 others
 const picks=new Set<string>(['personal',value,...(profile.data?.priorities??[])]);
 // the dot carries the colour; the name is already in the select
 return <div><div className="relative flex items-center"><span className="category-dot pointer-events-none absolute left-3" data-colour={cats.find(value)?.colour}/><select aria-label="Category" name={name} value={value} onChange={e=>{if(e.target.value==='new'){setCreating(true);return;}onChange(e.target.value);}} className={`${className} w-full min-w-0 border border-line bg-paper pl-7`}>{([['Your picks',(c:{key:string;custom:boolean})=>c.custom||picks.has(c.key)],['More',(c:{key:string;custom:boolean})=>!c.custom&&!picks.has(c.key)]] as const).map(([label,keep])=>{const list=cats.items.filter(c=>keep(c)&&(!allowed||allowed.includes(c.key)));return list.length?<optgroup key={label} label={label}>{list.map(c=><option key={c.key} value={c.key}>{c.name}</option>)}</optgroup>:null;})}<option value="new">+ New category…</option></select></div>{creating&&<CategoryEditor onCancel={()=>setCreating(false)} onSaved={key=>{onChange(key);setCreating(false);}}/>}</div>;
}
export function CategoryEditor({initial,onCancel,onSaved}:{initial?:{id:string;name:string;colour:string;icon:string|null};onCancel:()=>void;onSaved:(key:string)=>void}) {
 const [name,setName]=useState(initial?.name??'');const [colour,setColour]=useState(initial?.colour??'olive');const [icon,setIcon]=useState(initial?.icon??'');const m=useCategoryMutations();
 return <div className="mt-3 space-y-3 border-t border-line pt-3"><label className="block text-[13px]">Category name<input aria-label="Category name" maxLength={40} value={name} onChange={e=>setName(e.target.value)} className="mt-1 h-10 w-full rounded-lg border border-line bg-paper px-3"/></label><div className="flex flex-wrap items-center gap-2">{COLOURS.map(c=><DFButton key={c} size="icon" variant={colour===c?'outline':'quiet'} aria-label={`${c} colour`} aria-pressed={colour===c} onClick={()=>setColour(c)}><span className="category-dot" data-colour={c}/></DFButton>)}<select aria-label="Category icon" value={icon} onChange={e=>setIcon(e.target.value)} className="h-9 rounded-lg border border-line bg-paper"><option value="">No icon</option>{Object.keys(icons).map(k=><option key={k} value={k}>{categoryName(k)}</option>)}</select></div><div className="flex gap-2"><DFButton size="sm" disabled={!name.trim()||m.save.isPending} onClick={()=>m.save.mutate({id:initial?.id,name:name.trim(),colour,icon:icon||null},{onSuccess:c=>onSaved(`custom:${c.id}`),onError:e=>toast.error(e.message)})}>Save category</DFButton><DFButton size="sm" variant="quiet" onClick={onCancel}>Cancel</DFButton></div></div>;
}
export function ManageCategories() {
 const cats=useCategories();const m=useCategoryMutations();const [editing,setEditing]=useState<string|null>(null);const qc=useQueryClient();
 return <section><h2 className="text-[18px] font-extrabold">Manage categories</h2><ul className="mt-3 divide-y divide-line">{(cats.data??[]).map(c=><li key={c.id} className="py-3">{editing===c.id?<CategoryEditor initial={c} onCancel={()=>setEditing(null)} onSaved={()=>setEditing(null)}/>:<div className="flex items-center gap-2"><CategoryLabel categoryKey={`custom:${c.id}`}/><DFButton size="sm" variant="ghost" className="ml-auto" onClick={()=>setEditing(c.id)}>Edit</DFButton><DFButton size="sm" variant="danger" onClick={()=>removeWithUndo({qc,queryKey:'categories',id:c.id,message:`Deleted ${c.name}. Its items move to Personal.`,commit:()=>m.remove.mutateAsync(c.id)})}>Delete</DFButton></div>}</li>)}</ul>{editing==='new'?<CategoryEditor onCancel={()=>setEditing(null)} onSaved={()=>setEditing(null)}/>:<DFButton className="mt-3" size="sm" variant="outline" onClick={()=>setEditing('new')}>+ New category</DFButton>}</section>;
}
