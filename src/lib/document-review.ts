/// <reference lib="es2022.intl" />
export interface SentenceBias {
  text: string;
  severity: "none" | "low" | "medium" | "high";
  biasType?: string;
  explanation?: string;
}
const rules = [
  {pattern:/\b(always|never|everyone|no one|guaranteed|undeniable|certainly|impossible)\b/i, label:"Overconfidence risk", explanation:"Absolute or certainty language may hide uncertainty. Check the evidence and exceptions."},
  {pattern:/\b(ignore|disregard|dismiss|irrelevant)\b.{0,45}\b(evidence|counterexamples?|contrary|alternatives?|criticism)\b/i, label:"Confirmation risk", explanation:"Language dismissing contrary evidence is worth reviewing. Test disconfirming evidence before drawing a conclusion."},
  {pattern:/\b(just because|one example|I heard|someone told me|my experience proves)\b/i, label:"Availability risk", explanation:"An anecdotal reference may not represent the wider population. Seek representative evidence."},
  {pattern:/\b(original price|initial estimate|first offer|starting price)\b/i, label:"Anchoring risk", explanation:"An initial reference point may influence judgment. Compare independent benchmarks."},
] as const;

export function reviewDocumentLocally(text:string):SentenceBias[]{
  const segments=typeof Intl.Segmenter === "function" ? [...new Intl.Segmenter("en",{granularity:"sentence"}).segment(text)].map(s=>s.segment) :
    text.match(/[^.!?\n]+[.!?]*/g)??[text];
  return segments.map(segment=>segment.trim()).filter(Boolean).map(sentence=>{
    const match=rules.find(r=>r.pattern.test(sentence));
    return match?{text:sentence,severity:"low",biasType:match.label,explanation:match.explanation}:{text:sentence,severity:"none"};
  });
}
