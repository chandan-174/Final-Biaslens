import Papa from "papaparse";
import { formatNumber, profileColumns } from "@/lib/csv-parser";
import { improvementByType } from "@/lib/bias-detector";
import { useState } from "react";
import { Download, Image, FileText } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { toast } from "sonner";
import type { ParsedCSV } from "@/lib/csv-parser";
import type { BiasAlert } from "@/lib/bias-detector";

interface ExportButtonsProps {
  parsedData: ParsedCSV;
  biasAlerts: BiasAlert[];
  kpis: { label: string; value: string; change: string; up: boolean }[];
}

const ExportButtons = ({ parsedData, biasAlerts, kpis }: ExportButtonsProps) => {
  const [exporting, setExporting] = useState(false);

  // 🔥 EXPORT PNG
  const exportChartPNG = async () => {
    setExporting(true);
    try {
      const { default: html2canvas } = await import("html2canvas");

      const chartEl = document.querySelector(
        "[data-chart-export]"
      ) as HTMLElement | null;

      if (!chartEl) {
        toast.error("No chart element found to export.");
        return;
      }

      const canvas = await html2canvas(chartEl, {
        backgroundColor: "#020817",
        scale: 2,
      });

      const link = document.createElement("a");
      link.download = `${parsedData.fileName.split(".")[0]}-chart.png`;
      link.href = canvas.toDataURL("image/png");
      link.click();

      toast.success("Chart exported as PNG");
    } catch (err) {
      console.error(err);
      toast.error("Failed to export chart");
    } finally {
      setExporting(false);
    }
  };

  // 🔥 EXPORT PDF (FIXED)
  const exportPDF = async () => {
    setExporting(true);

    try {
      const { default: jsPDF } = await import("jspdf");
      const { default: html2canvas } = await import("html2canvas");

      const doc = new jsPDF({ orientation:"portrait",unit:"mm",format:"a4" });
      let y=18;
      const line = (value:string, title=false)=> {
        doc.setFont("helvetica",title?"bold":"normal");doc.setFontSize(title?13:10);
        const lines=doc.splitTextToSize(value,180) as string[];
        for(const text of lines){
          if(y>278){doc.addPage();y=18;}
          doc.text(text,15,y);y+=title?7:5;
        }
        y+=2;
      };
      line("BiasLens | Decision review report", true);
      line(`File: ${parsedData.fileName} | ${parsedData.rowCount} rows, ${parsedData.colCount} columns`);
      line("Generated: "+new Date().toISOString());
      line("Statistical screening only. Findings do not establish cognitive bias, causality, fairness, or representativeness.");
      line("Dataset overview",true);
      for(const k of kpis)line(`${k.label}: ${k.value} (${k.change})`);
      line("Column profiles",true);
      for(const p of profileColumns(parsedData))line(`${p.column}: valid ${p.valid}, missing ${p.missing}, distinct ${p.distinct}; mean ${formatNumber(p.mean)}, median ${formatNumber(p.median)}, sample SD ${formatNumber(p.stddev)}`);
      line(`Risk indicators (${biasAlerts.length})`,true);
      if (!biasAlerts.length) line("No indicators triggered by the implemented rules. This is not evidence of absence of bias.");
      for(const a of biasAlerts){line(`[${a.severity}] ${a.title} ${a.affectedColumn??""}: ${a.description}`);line("Review: "+improvementByType[a.type]);}
      const chartEl=document.querySelector("[data-chart-export]") as HTMLElement|null;
      if(chartEl){
        try {
          const canvas=await html2canvas(chartEl,{scale:2,backgroundColor:"#020817"});
          doc.addPage();y=18;line("Selected chart (first 500 records maximum)",true);
          const ratio=canvas.height/canvas.width;
          const width=Math.min(180,240/ratio);
          doc.addImage(canvas.toDataURL("image/png"),"PNG",15,y,width,width*ratio);
        }catch{line("Chart image could not be included. Numerical summary is complete.");}
      }

      // SAVE
      doc.save(`${parsedData.fileName.split(".")[0]}-report.pdf`);

      toast.success("Report exported as PDF");
    } catch (err) {
      console.error(err);
      toast.error("Failed to export PDF");
    } finally {
      setExporting(false);
    }
  };

  const exportCSV=()=>{
    const csv=Papa.unparse({fields:parsedData.headers,data:parsedData.rows.map(row=>parsedData.headers.map(h=>row[h]??""))},{escapeFormulae:true});
    const url=URL.createObjectURL(new Blob([csv],{type:"text/csv;charset=utf-8"}));
    const link=document.createElement("a");link.href=url;link.download="biaslens-data.csv";link.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
    toast.success("CSV exported");
  };
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="outline" size="sm" className="text-xs" disabled={exporting}>
          <Download size={14} className="mr-1.5" />
          {exporting ? "Exporting…" : "Export"}
        </Button>
      </DropdownMenuTrigger>

      <DropdownMenuContent align="end">
        <DropdownMenuItem onClick={exportCSV}><FileText size={14} className="mr-2"/> Export data as safe CSV</DropdownMenuItem>
        <DropdownMenuItem onClick={exportChartPNG} className="text-xs cursor-pointer">
          <Image size={14} className="mr-2" /> Chart as PNG
        </DropdownMenuItem>

        <DropdownMenuItem onClick={exportPDF} className="text-xs cursor-pointer">
          <FileText size={14} className="mr-2" /> Full Report as PDF
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
};

export default ExportButtons;
