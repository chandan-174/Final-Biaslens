import Papa from "papaparse";
import { MAX_COLUMNS, MAX_DATA_BYTES, MAX_ROWS, parseCSVFile, parseCSVText } from "./csv-parser";

const extension = (file: File) => file.name.split(".").pop()?.toLowerCase();
export async function parseDatasetFile(file: File) {
  if (file.size > MAX_DATA_BYTES) throw new Error("Maximum file size is 5 MB.");
  if (extension(file) === "csv") return parseCSVFile(file);
  if (extension(file) !== "xlsx") throw new Error("Choose CSV or XLSX; convert legacy XLS files to XLSX first.");
  const {readSheet}=await import("read-excel-file/browser");
  const rows=await readSheet(file);
  if (!rows.length) throw new Error("The first worksheet is empty.");
  if (rows.length > MAX_ROWS+1 || rows.some(row=>row.length>MAX_COLUMNS)) throw new Error("Limit: 10,000 rows and 80 columns.");
  const width=rows[0].length;
  if(rows.some(row=>row.slice(width).some(cell=>cell!==null)))throw new Error("Some records have values beyond the header.");
  return parseCSVText(Papa.unparse(rows.map(row=>Array.from({length:width},(_,i)=>row[i] instanceof Date?(row[i] as Date).toISOString():row[i]??""))), file.name);
}

export const MAX_DOCUMENT_CHARS = 24000;
export async function parseDocument(file: File): Promise<string> {
  if (file.size > MAX_DATA_BYTES) throw new Error("Maximum file size is 5 MB.");
  let text: string;
  if (extension(file) === "txt") text = await file.text();
  else if (extension(file) === "docx") {
    const mammoth = await import("mammoth");
    text = (await mammoth.extractRawText({arrayBuffer:await file.arrayBuffer()})).value;
  } else if (extension(file) === "pdf") {
    const pdfjs = await import("pdfjs-dist");
    const {default: worker} = await import("pdfjs-dist/build/pdf.worker.min.mjs?url");
    pdfjs.GlobalWorkerOptions.workerSrc = worker;
    const task=pdfjs.getDocument({data:await file.arrayBuffer(), isEvalSupported:false});
    try {
      const pdf=await task.promise;
      if (pdf.numPages>40) throw new Error("PDF limit: 40 pages.");
      text="";
      for (let i=1;i<=pdf.numPages;i++) {
        const page=await pdf.getPage(i);
        const content=await page.getTextContent();
        text += content.items.map(item => "str" in item ? item.str+(item.hasEOL?"\n":" ") : "").join("")+"\n";
        page.cleanup();
        if (text.length>MAX_DOCUMENT_CHARS) throw new Error("Extracted document exceeds 24,000 characters.");
      }
    } finally { await task.destroy(); }
  } else throw new Error("Choose TXT, PDF or DOCX.");
  text=text.trim();
  if (!text) throw new Error("No text extracted. Image-only PDFs require OCR, which is not supported.");
  if (text.length>MAX_DOCUMENT_CHARS) throw new Error("Document exceeds 24,000 characters.");
  return text;
}
