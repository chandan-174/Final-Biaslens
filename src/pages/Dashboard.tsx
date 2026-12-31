import { useEffect, useMemo, useRef, useState } from "react";
import { Upload, Save, Sparkles, Database, Info } from "lucide-react";
import { Button } from "@/components/ui/button";
import { toast } from "sonner";
import { computeKPIs, computePieData, profileColumns, formatNumber, type ParsedCSV } from "@/lib/csv-parser";
import { detectBiases, improvementByType } from "@/lib/bias-detector";
import FileUploadZone from "@/components/dashboard/FileUploadZone";
import KPICards from "@/components/dashboard/KPICards";
import MainChart from "@/components/dashboard/MainChart";
import PieBreakdown from "@/components/dashboard/PieBreakdown";
import DataTable from "@/components/dashboard/DataTable";
import BiasAlerts from "@/components/dashboard/BiasAlerts";
import BiasBreakdown from "@/components/dashboard/BiasBreakdown";
import ExportButtons from "@/components/dashboard/ExportButtons";
import { parseDatasetFile } from "@/lib/file-parser";
import { useAuth } from "@/contexts/AuthContext";
import { workspaceStorage } from "@/lib/workspace-storage";
import { aiRequest } from "@/lib/ai-api";

const DashboardWorkspace = ({userId}: {userId:string}) => {
  const storage = useMemo(() => workspaceStorage(userId), [userId]);
  const [dataset, setDataset] = useState<ParsedCSV|null>(null);
  const [loading, setLoading] = useState(false);
  const [aiLoading,setAiLoading] = useState(false);
  const [aiInsights,setAiInsights] = useState("");
  const [category,setCategory] = useState("");
  const [metric,setMetric] = useState("");
  const generation=useRef(0);
  const alerts=useMemo(() => dataset ? detectBiases(dataset) : [], [dataset]);
  const profiles=useMemo(() => dataset ? profileColumns(dataset) : [], [dataset]);
  useEffect(() => {
    try {
      const restore=storage.getItem("restoreDashboard");
      const saved=restore ? JSON.parse(restore).parsedData : JSON.parse(storage.getItem("csvData") || "null");
      if (saved?.rowCount && Array.isArray(saved.rows) && Array.isArray(saved.headers) && Array.isArray(saved.numericColumns) && Array.isArray(saved.categoricalColumns)) setDataset(saved);
      storage.removeItem("restoreDashboard");
    } catch { toast.warning("Saved workspace could not be restored."); }
    return () => { generation.current++; };
  },[storage]);
  useEffect(() => {
    setMetric(dataset?.numericColumns[0] || "");
    setCategory(dataset?.categoricalColumns[0] || "");
    setAiInsights("");
  },[dataset]);
  const handleFile=async(file:File) => {
    setLoading(true);
    try {
      const next=await parseDatasetFile(file);
      generation.current++;
      setDataset(next);
      try { storage.setItem("csvData",JSON.stringify(next)); } catch { toast.warning("Browser storage is full; analysis is available for this session."); }
      toast.success(`Loaded ${next.rowCount} rows × ${next.colCount} columns`);
    } catch (e) { toast.error(e instanceof Error ? e.message : "Could not read file."); }
    finally {setLoading(false);}
  };
  const sample=()=> {
    const rows=Array.from({length:60},(_,i)=>`${i+1},${i<45?"North":i<55?"South":"West"},${i%9===0?"":30+(i*13)%70},${i===59?900:100+(i*17)%75}`);
    void handleFile(new File(["record_id,region,orders,revenue\n"+rows.join("\n")],"synthetic-demo.csv",{type:"text/csv"}));
  };
  const save=()=> {
    if (!dataset) return;
    try {
      const existing=JSON.parse(storage.getItem("dashboardHistory") || "[]");
      storage.setItem("dashboardHistory",JSON.stringify([{id:Date.now(),type:"dashboard",title:dataset.fileName,created_at:new Date().toISOString(),parsedData:dataset,biasAlerts:alerts},...existing].slice(0,15)));
      toast.success("Analysis saved on this device.");
    } catch {toast.error("Could not save: browser storage may be full.");}
  };
  const askAI=async()=> {
    if (!dataset) return;
    const request=++generation.current;
    setAiLoading(true);setAiInsights("");
    try {
      const summary={rows:dataset.rowCount,columns:dataset.colCount,profiles:profiles.slice(0,12),findings:alerts.slice(0,12)};
      const prompt="Review these aggregate statistics, not individual records. Identify supported findings, limitations, and next validation steps. Do not infer causality or prove bias. "+JSON.stringify(summary).slice(0,6500);
      const response=await aiRequest("chat",{messages:[{role:"user",content:prompt}]},userId);
      const result=await response.json();
      if (!response.ok) throw new Error(result.error || "AI is unavailable.");
      const answer=JSON.parse(result.content).analytics;
      if (request===generation.current) setAiInsights(answer);
    } catch(e) { if(request===generation.current) toast.error(e instanceof Error ? e.message : "AI is unavailable.");}
    finally {if(request===generation.current)setAiLoading(false);}
  };
  if (!dataset) return <div className="p-4 sm:p-6 space-y-6">
    <div><h1 className="font-display font-extrabold text-2xl">Decision workspace</h1>
    <p className="text-sm text-muted-foreground mt-1">Explore structured data, inspect potential risks and document better decisions.</p></div>
    <FileUploadZone onFileSelect={handleFile} isLoading={loading}/>
    <div className="bg-card border rounded-xl p-5 flex flex-wrap gap-4 items-center justify-between">
      <div><h2 className="font-semibold text-sm">Explore a synthetic dataset</h2><p className="text-xs text-muted-foreground">60 fictional records with missing values, category imbalance and an unusual revenue observation.</p></div>
      <Button variant="outline" disabled={loading} onClick={sample}><Database size={14} className="mr-2"/> Load demo data</Button>
    </div><BiasBreakdown/>
  </div>;
  const kpis=computeKPIs(dataset);
  let rowKey="__row";while(dataset.headers.includes(rowKey))rowKey+="_";
  const xKey=category || rowKey;
  const chartRows=dataset.rows.slice(0,500).map((r,i)=>({...r,[rowKey]:i+1}));
  const pie=computePieData(dataset,category);
  return <div className="p-4 sm:p-6 space-y-5">
    <div className="flex flex-wrap gap-3 items-center justify-between">
      <div className="min-w-0"><h1 className="font-display font-extrabold text-xl">Decision workspace</h1>
        <p className="text-xs text-muted-foreground break-all">{dataset.fileName} · {dataset.rowCount} rows · {dataset.colCount} columns{dataset.fileName==="synthetic-demo.csv"?" · Synthetic demo":""}</p></div>
      <div className="flex flex-wrap gap-2">
        <ExportButtons parsedData={dataset} biasAlerts={alerts} kpis={kpis}/>
        <Button size="sm" variant="outline" onClick={save}><Save size={14} className="mr-1.5"/> Save</Button>
        <Button size="sm" variant="outline" disabled={aiLoading} onClick={()=>{generation.current++;setDataset(null);try{storage.removeItem("csvData");storage.removeItem("biasAlerts");}catch{/* storage unavailable */}}}><Upload size={14} className="mr-1.5"/> New upload</Button>
      </div>
    </div>
    <KPICards kpis={kpis}/>
    <div className="bg-card border rounded-xl p-4 flex gap-3"><Info size={18} className="shrink-0 text-primary"/><div>
      <h2 className="font-semibold text-sm">Review before deciding</h2><p className="text-xs text-muted-foreground mt-1">Screening found {alerts.length} statistical risk indicators ({alerts.filter(a=>a.severity==="high").length} high priority). These rules do not prove cognitive bias, causation, fairness, or representativeness. Validate the sampling process and domain context.</p>
    </div></div>
    <BiasAlerts key={dataset.fileName+dataset.rowCount} alerts={alerts}/>
    <div className="grid lg:grid-cols-3 gap-4">
      <div className="lg:col-span-2 min-w-0 space-y-3"><div className="flex flex-wrap gap-2 items-center">
        <label className="text-xs">Metric <select className="ml-2 bg-background border rounded p-2 max-w-48" value={metric} onChange={e=>setMetric(e.target.value)}>{dataset.numericColumns.map(c=><option key={c}>{c}</option>)}</select></label>
        <label className="text-xs">Category <select className="ml-2 bg-background border rounded p-2 max-w-48" value={category} onChange={e=>setCategory(e.target.value)}><option value="">Row index</option>{dataset.categoricalColumns.map(c=><option key={c}>{c}</option>)}</select></label>
      </div>{metric?<><MainChart data={chartRows} xKey={xKey} yKeys={[metric]}/><p className="text-xs text-muted-foreground">First {chartRows.length} of {dataset.rowCount} rows in original file order; line or area charts do not establish a time trend.</p></>:<div className="bg-card border rounded-xl p-6 text-sm text-muted-foreground">No entirely numeric columns. Inspect category counts and column profiles below.</div>}</div>
      {pie.length>0 && <PieBreakdown data={pie} title={`Record counts · ${category}`}/>}
    </div>
    <section className="bg-card border rounded-xl p-4"><h2 className="font-semibold text-sm mb-3">Column profiles</h2>
      <div className="overflow-x-auto"><table className="w-full text-xs text-left whitespace-nowrap"><thead><tr className="text-muted-foreground border-b">{["Column","Valid","Missing","Distinct","Mean","Median","Min","Max","Sample SD"].map(h=><th className="p-2" key={h}>{h}</th>)}</tr></thead>
      <tbody>{profiles.map(p=><tr key={p.column} className="border-b">{[p.column,p.valid,p.missing,p.distinct,formatNumber(p.mean),formatNumber(p.median),formatNumber(p.min),formatNumber(p.max),formatNumber(p.stddev)].map((v,i)=><td className="p-2" key={i}>{v}</td>)}</tr>)}</tbody></table></div>
      <p className="text-xs text-muted-foreground mt-3">Numeric metrics exclude blanks; identifiers and mixed-type columns are treated as text.</p>
    </section>
    <section className="bg-card border rounded-xl p-4 space-y-3"><h2 className="font-semibold text-sm">Decision checklist</h2>
      <ul className="list-disc pl-5 text-xs text-muted-foreground space-y-2"><li>Define the decision, population, outcome and time period.</li>{[...new Set(alerts.map(a=>improvementByType[a.type]))].map(a=><li key={a}>{a}</li>)}<li>Document alternative explanations and what evidence could change the decision.</li></ul>
      <div className="border-t pt-3"><Button size="sm" disabled={aiLoading} onClick={askAI}><Sparkles size={14} className="mr-2"/>{aiLoading?"Reviewing…":"Request AI review"}</Button>
        <p className="text-xs text-muted-foreground mt-2">Optional: sends up to 12 column profiles and findings (including column names) to Gemini; no individual rows. Do not send confidential information. AI output may be wrong.</p>
        {aiInsights && <p className="bg-muted rounded p-3 text-xs whitespace-pre-wrap mt-3">{aiInsights}</p>}
      </div>
    </section>
    <DataTable headers={dataset.headers} rows={dataset.rows}/>
  </div>;
};
export default function Dashboard(){
  const {user}=useAuth();
  return user ? <DashboardWorkspace key={user.id} userId={user.id}/> : null;
}
