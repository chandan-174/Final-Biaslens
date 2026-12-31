import {describe,expect,it} from "vitest";
import {parseCSVText,profileColumns,computePieData,computeKPIs} from "@/lib/csv-parser";
import {detectBiases} from "@/lib/bias-detector";
import {reviewDocumentLocally} from "@/lib/document-review";
describe("structured analysis",()=>{
  it("preserves identifiers and missing values, calculates valid-only statistics",()=>{
    const d=parseCSVText("id,value,category\n001,1,A\n002,,B\n003,3,A","metrics.csv");
    expect(d.numericColumns).toEqual(["value"]);
    expect(d.rows[0].id).toBe("001");expect(d.rows[1].value).toBe("");
    expect(profileColumns(d)[1]).toMatchObject({valid:2,missing:1,mean:2,median:2,min:1,max:3,stddev:Math.sqrt(2)});
    expect(computeKPIs(d)[2].value).toBe("1");
  });
  it("rejects malformed, duplicate-header and oversized files",()=>{
    expect(()=>parseCSVText("a,a\n1,2","bad.csv")).toThrow();
    expect(()=>parseCSVText("a,b\n1,2\n3","bad.csv")).toThrow();
    expect(()=>parseCSVText("a\n"+Array(10001).fill("1").join("\n"),"bad.csv")).toThrow();
  });
  it("does not infer a mixed column as numeric from an early sample",()=>{
    const d=parseCSVText("amount\n"+Array(25).fill("2").join("\n")+"\nunknown","mixed.csv");
    expect(d.numericColumns).toEqual([]);
  });
  it("counts every row and groups tail categories without negative slices",()=>{
    const d=parseCSVText("group,value\nA,-1\nB,0\nC,2\nD,3\nE,4\nF,5\nG,6\n,7","test.csv");
    expect(computePieData(d,"group").reduce((s,r)=>s+r.value,0)).toBe(8);
    expect(computePieData(d,"group")).toContainEqual({name:"Other categories",value:2});
    expect(computePieData(d,"group")).toContainEqual({name:"Missing values",value:1});
  });
  it("flags missingness without pretending missing records are zeros or proving bias",()=>{
    const d=parseCSVText("id,value\n1,10\n2,\n3,10\n4,10","test.csv");
    expect(detectBiases(d).some(a=>a.title==="Missing values")).toBe(true);
    expect(detectBiases(d).some(a=>a.type==="outlier")).toBe(false);
  });
  it("flags binary imbalance and actual IQR outliers",()=>{
    const d=parseCSVText("group,amount\n"+Array.from({length:40},(_,i)=>`${i===39?"B":"A"},${i===39?1000:10}`).join("\n"),"test.csv");
    expect(detectBiases(d).some(a=>a.title==="Category concentration")).toBe(true);
    expect(detectBiases(d).some(a=>a.title==="IQR outliers")).toBe(true);
  });
});
describe("local document review",()=>{
  it("flags language patterns and preserves actual source text",()=>{
    const result=reviewDocumentLocally("This will always work. Compare the evidence.");
    expect(result[0]).toMatchObject({text:"This will always work.",severity:"low",biasType:"Overconfidence risk"});
    expect(result[1]).toMatchObject({text:"Compare the evidence.",severity:"none"});
  });
});
