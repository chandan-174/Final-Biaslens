import { isMissing, numericValue, quantile, type ParsedCSV } from "./csv-parser";

export interface BiasAlert {
  type: "sampling" | "survivorship" | "outlier" | "confirmation" | "anchoring" | "distribution";
  severity: "low" | "medium" | "high";
  title: string;
  description: string;
  affectedColumn?: string;
}

export const improvementByType: Record<BiasAlert["type"], string> = {
  sampling: "Check the sampling frame, representativeness and period; collect independent evidence before extrapolating.",
  survivorship: "Investigate why values are missing and compare complete and incomplete records before choosing an imputation strategy.",
  outlier: "Verify unusual records with their source. Compare median/IQR and mean; do not remove legitimate extremes automatically.",
  confirmation: "Compare subgroups and relevant population proportions. Imbalance alone does not establish unfairness.",
  anchoring: "Review the full distribution and use robust summaries; examine whether assumptions change conclusions.",
  distribution: "Check measurement, rounding, duplication and filtering; confirm uniformity is expected.",
};

export function detectBiases(data: ParsedCSV): BiasAlert[] {
  const alerts: BiasAlert[] = [];
  if (data.rowCount < 100) alerts.push({type:"sampling", severity:data.rowCount < 30 ? "high" : "medium",
    title:"Limited sample size", description:`Only ${data.rowCount} rows. This screening threshold is heuristic; adequate sample size depends on variability, design and intended inference.`});
  for (const column of data.headers) {
    const present = data.rows.map(r => r[column]).filter(v => !isMissing(v));
    const missing = data.rowCount - present.length;
    const pct = 100 * missing / data.rowCount;
    if (pct > 20) alerts.push({type:"survivorship", severity:pct > 50 ? "high" : "medium", title:"Missing values",
      affectedColumn:column, description:`${missing}/${data.rowCount} cells (${pct.toFixed(1)}%) are missing. Missingness may affect estimates; its mechanism is unknown.`});
    if (data.numericColumns.includes(column)) {
      const values = present.map(numericValue).filter((n): n is number => n !== undefined).sort((a,b) => a-b);
      if (values.length < 4) continue;
      const q1=quantile(values,.25), q3=quantile(values,.75), iqr=q3-q1;
      const outliers=values.filter(n => n < q1-1.5*iqr || n > q3+1.5*iqr).length;
      if (outliers) alerts.push({type:"outlier", severity:outliers/values.length > .15 ? "medium" : "low", title:"IQR outliers",
        affectedColumn:column, description:`${outliers}/${values.length} valid values fall outside the 1.5 × IQR fences. These are unusual by this rule, not necessarily errors.`});
      if (values.length >= 10 && values[0]===values[values.length-1]) alerts.push({type:"distribution", severity:"low",title:"Constant numeric column",
        affectedColumn:column,description:`All ${values.length} valid values are identical. This field cannot explain variation within this dataset.`});
      if (values.length >= 10 && iqr>0) {
        const bowley=(q3+q1-2*quantile(values,.5))/iqr;
        if (Math.abs(bowley)>.5) alerts.push({type:"anchoring",severity:"low",title:"Asymmetric middle distribution",
          affectedColumn:column,description:`Quartile skewness is ${bowley.toFixed(2)} (range -1 to 1). The central distribution is asymmetric; examine median and quantiles.`});
      }
    } else {
      const counts = new Map<string,number>();
      for (const v of present) counts.set(String(v),(counts.get(String(v))??0)+1);
      const max = Math.max(0,...counts.values());
      if (counts.size >= 2 && counts.size <= 30 && present.length && max/present.length>.7) alerts.push({
        type:"confirmation",severity:max/present.length>.9?"medium":"low", title:"Category concentration",affectedColumn:column,
        description:`One category represents ${(100*max/present.length).toFixed(1)}% of ${present.length} nonmissing rows. Check whether this reflects the target population.`});
    }
  }
  const order={high:0,medium:1,low:2};
  return alerts.sort((a,b)=>order[a.severity]-order[b.severity]);
}
