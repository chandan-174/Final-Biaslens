import { BarChart,Bar,XAxis,YAxis,Tooltip,ResponsiveContainer,CartesianGrid } from "recharts";
import { parseCSVText,computeKPIs,computePieData } from "@/lib/csv-parser";
import { detectBiases } from "@/lib/bias-detector";
const demo=parseCSVText("region,orders\n"+Array.from({length:60},(_,i)=>`${i<45?"North":i<55?"South":"West"},${i%9===0?"":30+(i*13)%70}`).join("\n"),"synthetic-demo.csv");
const findings=detectBiases(demo);
export default function DashboardPreview(){
  return <div className="rounded-2xl border border-border bg-card/60 shadow-2xl p-5 space-y-5">
    <div className="flex justify-between flex-wrap gap-2"><h2 className="font-semibold text-sm">Decision workspace preview</h2><span className="text-xs text-muted-foreground">Synthetic example</span></div>
    <div className="grid grid-cols-2 gap-3">{computeKPIs(demo).map(k=><div key={k.label} className="bg-background border rounded-xl p-3"><p className="text-xs text-muted-foreground">{k.label}</p><p className="font-bold text-xl">{k.value}</p><p className="text-xs text-muted-foreground">{k.change}</p></div>)}</div>
    <div><h3 className="text-xs text-muted-foreground mb-2">Record counts by region</h3><div className="h-40"><ResponsiveContainer width="100%" height="100%"><BarChart data={computePieData(demo,"region")}><CartesianGrid strokeOpacity={.1} vertical={false}/><XAxis dataKey="name" tick={{fontSize:11}}/><YAxis allowDecimals={false} tick={{fontSize:11}}/><Tooltip contentStyle={{background:"hsl(var(--card))",border:"1px solid hsl(var(--border))",borderRadius:8}}/><Bar dataKey="value" fill="#3b82f6" radius={[4,4,0,0]}/></BarChart></ResponsiveContainer></div></div>
    <div className="border border-warning/30 bg-warning/5 rounded-lg p-3 text-xs"><strong>{findings.length} review indicators</strong><p className="text-muted-foreground mt-1">One region represents 75% of records. Confirm whether the sample matches the target population.</p></div>
  </div>;
}
