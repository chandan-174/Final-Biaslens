import { useEffect,useMemo,useState } from "react";
import { useNavigate } from "react-router-dom";
import { useAuth } from "@/contexts/AuthContext";
import { workspaceStorage } from "@/lib/workspace-storage";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { toast } from "sonner";
import { Database, MessageSquare, FileText, Trash2 } from "lucide-react";

type Kind="dashboard"|"chat"|"scan";
interface Item {id:string;kind:Kind;title:string;date:string;detail:string}
interface Saved {id:number|string;title:string;created_at:string;parsedData:{rowCount:number};biasAlerts:unknown[]}
function HistoryWorkspace({userId}:{userId:string}){
  const storage=useMemo(()=>workspaceStorage(userId),[userId]);
  const navigate=useNavigate();
  const [items,setItems]=useState<Item[]>([]);
  const [filter,setFilter]=useState<Kind|"all">("all");
  const [loading,setLoading]=useState(true);
  const [error,setError]=useState("");
  const [revision,setRevision]=useState(0);
  const loadLocal=():Saved[]=>{
    const raw=JSON.parse(storage.getItem("dashboardHistory")||"[]");
    return Array.isArray(raw)?raw:[];
  };
  useEffect(()=>{
    let active=true;setLoading(true);setError("");
    (async()=>{
      let local:Item[]=[];
      try {local=loadLocal().map(d=>({id:String(d.id),kind:"dashboard",title:d.title,date:d.created_at,detail:`${d.parsedData?.rowCount??0} rows · This device`}));}
      catch {if(active)setError("Some local history could not be read.");}
      const [chats,scans]=await Promise.all([
        supabase.from("chat_sessions").select("id,title,created_at").eq("user_id",userId).order("created_at",{ascending:false}).limit(100),
        supabase.from("document_scans").select("id,title,created_at,bias_count").eq("user_id",userId).order("created_at",{ascending:false}).limit(100),
      ]);
      if(!active)return;
      if(chats.error||scans.error)setError("Some account history could not be loaded.");
      setItems([...local,...(chats.data??[]).map((d):Item=>({id:d.id,kind:"chat",title:d.title,date:d.created_at,detail:"Account history"})),
        ...(scans.data??[]).map((d):Item=>({id:d.id,kind:"scan",title:d.title,date:d.created_at,detail:`${d.bias_count} potential findings · Account history`}))].sort((a,b)=>Date.parse(b.date)-Date.parse(a.date)));
      setLoading(false);
    })().catch(()=>{if(active){setError("History unavailable.");setLoading(false);}});
    return()=>{active=false;};
  // storage is stable for this account.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  },[userId,revision]);
  const open=(item:Item)=>{
    try {
      if(item.kind==="dashboard"){
        const found=loadLocal().find(d=>String(d.id)===item.id);
        if(!found)throw Error("Analysis no longer available");
        storage.setItem("restoreDashboard",JSON.stringify(found));navigate("/dashboard");
      }else navigate(item.kind==="chat"?"/chat?session="+encodeURIComponent(item.id):"/scanner?scan="+encodeURIComponent(item.id));
    }catch {toast.error("Could not open analysis.");}
  };
  const remove=async(item:Item)=>{
    if(!window.confirm("Permanently delete this saved item?"))return;
    try {
      if(item.kind==="dashboard")storage.setItem("dashboardHistory",JSON.stringify(loadLocal().filter(d=>String(d.id)!==item.id)));
      else{
        const {error}=item.kind==="chat"?await supabase.from("chat_sessions").delete().eq("id",item.id).eq("user_id",userId):
          await supabase.from("document_scans").delete().eq("id",item.id).eq("user_id",userId);
        if(error)throw error;
      }
      setRevision(r=>r+1);toast.success("Saved item deleted.");
    }catch{toast.error("Deletion failed.");}
  };
  const filtered=items.filter(item=>filter==="all"||item.kind===filter);
  return <div className="p-4 sm:p-6 space-y-5">
    <div><h1 className="font-display font-extrabold text-xl">Analysis history</h1><p className="text-xs text-muted-foreground mt-1">Dashboard analyses stay on this device. Up to 100 recent chats and scans per category sync to your account.</p></div>
    <div className="flex flex-wrap gap-2">{(["all","dashboard","chat","scan"] as const).map(f=><Button key={f} size="sm" variant={f===filter?"default":"outline"} onClick={()=>setFilter(f)}>{f==="all"?"All":f==="dashboard"?"Datasets":f==="chat"?"Chats":"Scans"}</Button>)}</div>
    {error&&<p className="text-warning text-xs">{error}</p>}
    {loading?<p className="text-sm text-muted-foreground">Loading history…</p>:filtered.length===0?<div className="border border-dashed rounded-xl p-10 text-center text-sm text-muted-foreground">No saved items in this category.</div>:<div className="space-y-2">
      {filtered.map(item=>{const Icon=item.kind==="dashboard"?Database:item.kind==="chat"?MessageSquare:FileText;return <div key={item.kind+item.id} className="bg-card border rounded-xl p-3 flex gap-3 items-center"><Icon size={18} className="text-primary shrink-0"/><button onClick={()=>open(item)} className="text-left min-w-0 flex-1"><div className="text-sm font-semibold truncate">{item.title}</div><div className="text-xs text-muted-foreground">{item.detail} · {new Date(item.date).toLocaleDateString()}</div></button><Button size="icon" variant="ghost" aria-label={"Delete "+item.title} onClick={()=>void remove(item)}><Trash2 size={15}/></Button></div>})}
    </div>}
  </div>;
}
export default function HistoryPage(){const {user}=useAuth();return user?<HistoryWorkspace key={user.id} userId={user.id}/>:null;}
