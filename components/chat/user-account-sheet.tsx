"use client";
import { useState } from "react";
import { BottomSheet } from "@/components/ui/modal";
import type { UserIdentity, UserIdentityAccount } from "@/components/settings/user-identity";

type Props = { identity: UserIdentity; activeAccountId?: string; onSelect: (id?: string) => void; onSave: (accounts: UserIdentityAccount[]) => void; onSavePrimary?: (identity: Partial<UserIdentity>) => void; identityOptions?: UserIdentity[]; onSelectIdentity?: (id: string) => void; onClose: () => void };
const field: React.CSSProperties = { width:"100%", minHeight:42, boxSizing:"border-box", border:"1px solid var(--c-border, rgba(30,41,59,.12))", borderRadius:12, padding:"10px 12px", background:"var(--c-input-bg, rgba(255,255,255,.72))", color:"var(--c-text-title, #293241)", fontSize:14, outline:"none" };
const btn: React.CSSProperties = { border:"1px solid var(--c-border, rgba(30,41,59,.12))", borderRadius:10, minHeight:36, padding:"0 10px", background:"var(--c-card-bg, rgba(255,255,255,.72))", color:"var(--c-text-secondary, #64748b)", fontSize:12, fontWeight:600 };
const makeId = () => "user_account_" + Date.now() + "_" + Math.random().toString(36).slice(2,7);

export function UserAccountSheet({ identity, activeAccountId, onSelect, onSave, onSavePrimary, identityOptions = [], onSelectIdentity, onClose }: Props) {
 const accounts=identity.alternateAccounts||[];
 const [draft,setDraft]=useState<UserIdentityAccount|null>(null);
 const [editingId,setEditingId]=useState<string|null>(null);
 const [editingPrimary,setEditingPrimary]=useState(false);
 const start=(account?:UserIdentityAccount, primary=false)=>{
  setEditingPrimary(primary);
  setEditingId(primary?"__main__":account?.id||makeId());
  setDraft(account?{...account}:primary?{id:identity.id,name:identity.name,avatarUrl:identity.avatarUrl,bio:identity.bio||"",gender:identity.gender||"保密",age:identity.age||"",occupation:identity.occupation||"",customSettings:identity.customSettings||"",createdAt:""}:{id:makeId(),name:"",avatarUrl:"",bio:"",gender:identity.gender||"保密",age:"",occupation:"",customSettings:"",createdAt:new Date().toISOString()});
 };
 const patch=(v:Partial<UserIdentityAccount>)=>setDraft(d=>d?{...d,...v}:d);
 const save=()=>{
  if(!draft?.name.trim()||!editingId)return;
  if(editingPrimary) onSavePrimary?.({name:draft.name.trim(),avatarUrl:draft.avatarUrl,bio:draft.bio,gender:draft.gender,age:draft.age,occupation:draft.occupation,customSettings:draft.customSettings});
  else {const item={...draft,id:editingId,name:draft.name.trim()};onSave(accounts.some(a=>a.id===editingId)?accounts.map(a=>a.id===editingId?item:a):[...accounts,item]);}
  setDraft(null);setEditingId(null);setEditingPrimary(false);
 };
 const remove=(id:string)=>{onSave(accounts.filter(a=>a.id!==id));if(activeAccountId===id)onSelect(undefined);};
 const row=(account?:UserIdentityAccount)=>{
  const main=!account,id=account?.id,active=main?!activeAccountId:activeAccountId===id,name=main?identity.name:account!.name,avatar=main?identity.avatarUrl:account!.avatarUrl;
  return <div key={id||"main"} style={{display:"flex",alignItems:"center",gap:10,padding:12,borderRadius:16,border:active?"1px solid var(--c-accent, #8492a6)":"1px solid var(--c-border, rgba(30,41,59,.10))",background:active?"var(--c-card-active-bg, rgba(100,116,139,.09))":"var(--c-card-bg, rgba(255,255,255,.62))"}}>
   <button type="button" onClick={()=>onSelect(id)} style={{display:"flex",alignItems:"center",gap:10,flex:1,minWidth:0,border:0,padding:0,background:"transparent",textAlign:"left",color:"inherit"}}>
    <span style={{width:44,height:44,flex:"0 0 44px",borderRadius:14,overflow:"hidden",display:"grid",placeItems:"center",background:"var(--c-page-body-bg, #eef0f3)",fontSize:14,fontWeight:700}}>{avatar?<img src={avatar} alt="" style={{width:"100%",height:"100%",objectFit:"cover"}}/>:main?"我":"小号"}</span>
    <span style={{display:"grid",gap:4,minWidth:0}}><strong style={{fontSize:14,color:"var(--c-text-title, #293241)"}}>{name||"未命名用户"} <small style={{fontSize:10,fontWeight:500,opacity:.65}}>{main?"主号":"小号"}</small></strong><small style={{fontSize:11,color:"var(--c-text-secondary, #8a929d)"}}>{main?"当前用户主身份":"独立资料，共享主号关系"}</small></span>
   </button>
   {active?<span style={{fontSize:10,padding:"5px 8px",borderRadius:99,background:"var(--c-accent-soft, rgba(100,116,139,.13))"}}>当前使用</span>:<small>切换</small>}
   {(!main || onSavePrimary) && <button type="button" style={btn} onClick={()=>start(account,!account)}>编辑</button>}
   {account&&<button type="button" style={{...btn,color:"var(--c-danger, #b45353)"}} onClick={()=>remove(account.id)}>删除</button>}
  </div>;
 };
 return <BottomSheet title={(identity.name||"用户")+" · User"} onClose={onClose}>
  <div style={{display:"grid",gap:12,padding:"2px 2px 22px"}}>
   <div><strong style={{fontSize:15,color:"var(--c-text-title, #293241)"}}>当前 User</strong><p style={{fontSize:12,lineHeight:1.6,color:"var(--c-text-secondary, #89919d)"}}>切换身份后，聊天首页的「当前 User」联系人列表会同步更新。</p></div>
   {identityOptions.length > 1 && <div style={{display:"grid",gap:7}}><strong style={{fontSize:13,color:"var(--c-text-title, #293241)"}}>切换 User</strong>{identityOptions.map(item=><button key={item.id} type="button" onClick={()=>onSelectIdentity?.(item.id)} style={{display:"flex",alignItems:"center",gap:10,padding:10,borderRadius:13,border:item.id===identity.id?"1px solid var(--c-accent, #8492a6)":"1px solid var(--c-border, rgba(30,41,59,.10))",background:"var(--c-card-bg, rgba(255,255,255,.62))",textAlign:"left",color:"inherit"}}><span style={{width:34,height:34,borderRadius:11,overflow:"hidden",display:"grid",placeItems:"center",background:"var(--c-page-body-bg, #eef0f3)"}}>{item.avatarUrl?<img src={item.avatarUrl} alt="" style={{width:"100%",height:"100%",objectFit:"cover"}}/>:"我"}</span><span style={{flex:1,fontSize:13,fontWeight:600}}>{item.name||"未命名 User"}</span>{item.id===identity.id&&<small>当前</small>}</button>)}</div>}
   <div style={{display:"grid",gap:8}}>{row()}{accounts.map(row)}</div>
   {draft&&editingId?<section style={{display:"grid",gap:9,padding:14,borderRadius:16,border:"1px solid var(--c-border, rgba(30,41,59,.12))"}}>
    <strong>{editingPrimary?"编辑主号资料":accounts.some(a=>a.id===editingId)?"编辑用户小号":"创建用户小号"}</strong>
    <input style={field} value={draft.name} onChange={e=>patch({name:e.target.value})} placeholder="账号昵称（必填）"/>
    <input style={field} value={draft.avatarUrl||""} onChange={e=>patch({avatarUrl:e.target.value})} placeholder="头像 URL"/>
    <input style={field} value={draft.gender||""} onChange={e=>patch({gender:e.target.value})} placeholder="性别"/>
    <input style={field} value={draft.age||""} onChange={e=>patch({age:e.target.value})} placeholder="年龄"/>
    <input style={field} value={draft.occupation||""} onChange={e=>patch({occupation:e.target.value})} placeholder="职业"/>
    <textarea style={{...field,minHeight:72}} value={draft.bio||""} onChange={e=>patch({bio:e.target.value})} placeholder="个人简介"/>
    <textarea style={{...field,minHeight:88}} value={draft.customSettings||""} onChange={e=>patch({customSettings:e.target.value})} placeholder="人设 / 性格 / 说话风格"/>
    {!editingPrimary&&<p style={{fontSize:11,lineHeight:1.6,color:"var(--c-text-secondary, #858e9a)"}}>小号沿用主号的世界书、API、预设和好友关系，个人资料独立。</p>}
    <div style={{display:"flex",gap:8}}><button type="button" style={{...btn,flex:1,minHeight:42}} onClick={()=>{setDraft(null);setEditingId(null);setEditingPrimary(false)}}>取消</button><button type="button" disabled={!draft.name.trim()} style={{...btn,flex:1,minHeight:42,background:"var(--c-text-title, #293241)",color:"#fff",opacity:draft.name.trim()?1:.45}} onClick={save}>保存资料</button></div>
   </section>:<button type="button" onClick={()=>start()} style={{minHeight:48,border:"1px dashed var(--c-border, rgba(100,116,139,.35))",borderRadius:15,background:"transparent",color:"var(--c-text-title, #475569)",fontSize:13,fontWeight:650}}>＋ 添加用户小号</button>}
  </div>
 </BottomSheet>;
}