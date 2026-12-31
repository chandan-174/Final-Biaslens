import Papa from "papaparse";

export interface ParsedCSV {
  headers: string[];
  rows: Record<string, string | number>[];
  numericColumns: string[];
  categoricalColumns: string[];
  fileName: string;
  rowCount: number;
  colCount: number;
}

export const MAX_DATA_BYTES = 5 * 1024 * 1024;
export const MAX_ROWS = 10000;
export const MAX_COLUMNS = 80;
const numericPattern = /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i;
export const isMissing = (value: unknown) => value == null || String(value).trim() === "";
export function numericValue(value: unknown): number | undefined {
  if (isMissing(value)) return undefined;
  const str = String(value).trim();
  if (!numericPattern.test(str) || /^[+-]?0\d/.test(str)) return undefined;
  const n = Number(str);
  return Number.isFinite(n) && Math.abs(n) <= Number.MAX_SAFE_INTEGER ? n : undefined;
}

export function parseCSVText(text: string, fileName: string): ParsedCSV {
  const parsed = Papa.parse<string[]>(text, { skipEmptyLines: "greedy", preview: MAX_ROWS + 2 });
  const invalid=parsed.errors.find(e=>e.code!=="UndetectableDelimiter" || !parsed.data.every(r=>r.length===1));
  if (invalid) throw new Error("Invalid CSV: " + invalid.message);
  const [header, ...records] = parsed.data;
  if (!header || records.length === 0) throw new Error("The file needs a header and at least one data row.");
  const headers = header.map(h => h.trim());
  if (headers.length > MAX_COLUMNS || records.length > MAX_ROWS) throw new Error("Limit: 10,000 rows and 80 columns.");
  if (headers.some(h => !h || h.length > 150) || new Set(headers).size !== headers.length) throw new Error("Each column needs a unique, non-empty header of at most 150 characters.");
  if (records.some(r => r.length !== headers.length)) throw new Error("Some records have a different number of fields from the header.");
  if (records.some(r => r.some(v => v.length > 2000))) throw new Error("A cell exceeds 2,000 characters. Use Document Scanner for prose.");
  const rows = records.map(r => Object.fromEntries(headers.map((h, i) => [h, r[i].trim()])));
  const numericColumns = headers.filter(h => {
    const values = rows.map(r => r[h]).filter(v => !isMissing(v));
    return values.length > 0 && !/(^|[_\s-])(id|zip|postal|phone|code)([_\s-]|$)/i.test(h) &&
      values.every(v => numericValue(v) !== undefined);
  });
  return {
    headers, rows: rows.map(r => Object.fromEntries(headers.map(h => [h, numericColumns.includes(h) ? numericValue(r[h]) ?? "" : r[h]]))),
    numericColumns, categoricalColumns: headers.filter(h => !numericColumns.includes(h)),
    fileName, rowCount: rows.length, colCount: headers.length,
  };
}

export async function parseCSVFile(file: File): Promise<ParsedCSV> {
  if (file.size > MAX_DATA_BYTES) throw new Error("Maximum file size is 5 MB.");
  return parseCSVText(await file.text(), file.name);
}

export function quantile(sorted: number[], p: number) {
  const i = (sorted.length - 1) * p;
  const lower = Math.floor(i);
  return sorted[lower] + (sorted[Math.ceil(i)] - sorted[lower]) * (i - lower);
}

export function profileColumns(data: ParsedCSV) {
  return data.headers.map(column => {
    const values = data.rows.map(r => r[column]).filter(v => !isMissing(v));
    const nums = data.numericColumns.includes(column)
      ? values.map(numericValue).filter((v): v is number => v !== undefined).sort((a,b) => a-b) : [];
    const mean = nums.length ? nums.reduce((a,b) => a+b, 0) / nums.length : null;
    return { column, valid: values.length, missing: data.rowCount - values.length, distinct: new Set(values).size,
      mean, median: nums.length ? quantile(nums, .5) : null,
      min: nums.length ? nums[0] : null, max: nums.length ? nums[nums.length-1] : null,
      stddev: mean !== null && nums.length > 1 ? Math.sqrt(nums.reduce((s,n) => s + (n-mean)**2, 0)/(nums.length-1)) : null };
  });
}

export const formatNumber = (value: number | null) => value === null ? "—" :
  new Intl.NumberFormat(undefined, { maximumSignificantDigits: 6 }).format(value);

export function computeKPIs(data: ParsedCSV) {
  const missing = data.rows.reduce((sum,row) => sum + data.headers.filter(h => isMissing(row[h])).length, 0);
  const distinct = new Set(data.rows.map(r => JSON.stringify(data.headers.map(h => r[h])))).size;
  return [
    {label: "Records", value: formatNumber(data.rowCount), change: "All parsed rows", up: true},
    {label: "Columns", value: formatNumber(data.colCount), change: `${data.numericColumns.length} numeric`, up: true},
    {label: "Missing cells", value: formatNumber(missing), change: `${(missing/(data.rowCount*data.colCount)*100).toFixed(1)}% of cells`, up: true},
    {label: "Duplicate rows", value: formatNumber(data.rowCount-distinct), change: "Exact duplicates", up: true},
  ];
}

export function computePieData(data: ParsedCSV, column = data.categoricalColumns[0]) {
  if (!data.categoricalColumns.includes(column)) return [];
  const counts = new Map<string, number>();
  let missing = 0;
  data.rows.forEach(r => {
    if (isMissing(r[column])) { missing++; return; }
    const name = String(r[column]);
    counts.set(name, (counts.get(name) ?? 0) + 1);
  });
  const entries = [...counts].sort((a,b) => b[1]-a[1]);
  const result = entries.slice(0, 5).map(([name,value]) => ({name, value}));
  const other = entries.slice(5).reduce((s,[,n]) => s+n,0);
  const reserved = (label: string) => { while (counts.has(label)) label += " (group)"; return label; };
  if (other) result.push({name: reserved("Other categories"), value: other});
  if (missing) result.push({name: reserved("Missing values"), value: missing});
  return result;
}
