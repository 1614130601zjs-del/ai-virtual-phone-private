"use client";
import { useEffect, useState, type CSSProperties } from "react";
type DeviceCaps={torch?:boolean;brightness?:boolean;brightnessGranted?:boolean;dnd?:boolean;dndGranted?:boolean};
type DeviceResult={ok?:boolean;reason?:string;batteryPercent?:number;network?:string;on?:boolean};
type Api={getDeviceActionCapabilities?:()=>string;executeDeviceAction?:(action:string,args:string)=>string;openDevicePermissionSettings?:(which:string)=>boolean};
function api():Api|null{return typeof window==="undefined"?null:(window as Window & {AndroidShell?:Api}).AndroidShell??null;}
export function AndroidRealityPanel(){
 const [available,setAvailable]=useState(false),[caps,setCaps]=useState<DeviceCaps|null>(null),[snapshot,setSnapshot]=useState<DeviceResult|null>(null),[torchOn,setTorchOn]=useState(false),[brightness,setBrightness]=useState(55),[busy,setBusy]=useState(false),[message,setMessage]=useState("");
 const refresh=()=>{const a=api();if(!a?.getDeviceActionCapabilities){setAvailable(false);setCaps(null);return;}setAvailable(true);try{setCaps(JSON.parse(a.getDeviceActionCapabilities()) as DeviceCaps);}catch{setCaps(null);}};
 useEffect(()=>{refresh();},[]);
 const run=(action:string,args:Record<string,unknown>={})=>{const a=api();if(!a?.executeDeviceAction){setMessage("当前环境没有连接安卓原生桥。");return;}setBusy(true);try{const r=JSON.parse(a.executeDeviceAction(action,JSON.stringify(args))) as DeviceResult;if(!r.ok){setMessage(r.reason||"设备动作没有成功。");return;}setMessage("设备动作已执行。");if(action==="torch")setTorchOn(Boolean(r.on));if(action==="snapshot")setSnapshot(r);refresh();}catch{setMessage("原生桥返回的数据无法读取。");}finally{setBusy(false);}};
 const permission=(which:string)=>{if(!api()?.openDevicePermissionSettings?.(which))setMessage("无法打开系统授权页，请到手机设置中手动开启。");};
 const btn:CSSProperties={border:"1px solid var(--rb-border,rgba(127,127,127,.25))",borderRadius:12,background:"var(--rb-card,rgba(127,127,127,.08))",color:"inherit",padding:"9px 12px",fontSize:13};
 return <div style={{marginTop:14,padding:14,border:"1px solid var(--rb-border,rgba(127,127,127,.22))",borderRadius:16,background:"var(--rb-card,rgba(127,127,127,.045))"}}>
  <div style={{display:"flex",alignItems:"center",justifyContent:"space-between",gap:8}}><div><b style={{fontSize:14}}>安卓现实桥</b><div style={{fontSize:12,opacity:.65,marginTop:3}}>读取设备状态，并执行明确指定的一次性操作</div></div><span style={{fontSize:11,color:available?"#269b65":"var(--rb-muted,#888)"}}>{available?"原生桥已接通":"等待安卓壳"}</span></div>
  {!available?<p style={{fontSize:12,opacity:.7,margin:"12px 0 0"}}>请使用安装了新版 Float 安卓壳的设备打开此页面。</p>:<>
   <div style={{display:"flex",flexWrap:"wrap",gap:7,marginTop:12}}>
    <button type="button" style={btn} disabled={busy} onClick={()=>run("snapshot")}>读取手机状态</button>
    <button type="button" style={btn} disabled={busy||!caps?.torch} onClick={()=>run("torch",{on:!torchOn})}>{torchOn?"关闭手电筒":"打开手电筒"}</button>
    <button type="button" style={btn} disabled={busy} onClick={()=>run("volume",{stream:"media",mode:"down"})}>媒体音量 −</button>
    <button type="button" style={btn} disabled={busy} onClick={()=>run("volume",{stream:"media",mode:"up"})}>媒体音量 ＋</button>
   </div>
   {snapshot?<p style={{fontSize:12,margin:"10px 0 0",opacity:.8}}>电量：{snapshot.batteryPercent??"未知"}%　网络：{snapshot.network??"未知"}</p>:null}
   <div style={{display:"flex",alignItems:"center",gap:8,marginTop:12}}><span style={{fontSize:12,whiteSpace:"nowrap"}}>屏幕亮度</span><input aria-label="屏幕亮度" type="range" min="1" max="100" value={brightness} onChange={e=>setBrightness(Number(e.target.value))} style={{flex:1,minWidth:60}}/><span style={{fontSize:12,width:32}}>{brightness}%</span><button type="button" style={btn} disabled={busy} onClick={()=>run("brightness",{level:brightness})}>应用</button></div>
   {caps?.brightness&&!caps.brightnessGranted?<button type="button" style={{...btn,marginTop:8}} onClick={()=>permission("write_settings")}>授权修改亮度</button>:null}
   {caps?.dnd&&!caps.dndGranted?<button type="button" style={{...btn,marginTop:8}} onClick={()=>permission("dnd")}>授权勿扰模式</button>:null}
   <div style={{display:"flex",gap:8,marginTop:10}}><button type="button" style={btn} disabled={busy||!caps?.dnd||!caps.dndGranted} onClick={()=>run("dnd",{on:true})}>开启勿扰</button><button type="button" style={btn} disabled={busy||!caps?.dnd||!caps.dndGranted} onClick={()=>run("dnd",{on:false})}>关闭勿扰</button></div>
  </>}
  {message?<p role="status" style={{fontSize:12,margin:"10px 0 0",opacity:.8}}>{message}</p>:null}<p style={{fontSize:11,opacity:.55,margin:"10px 0 0"}}>敏感权限由你手动授权；每次设备操作都会返回执行结果。</p>
 </div>;
}