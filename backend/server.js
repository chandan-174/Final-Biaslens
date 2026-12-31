import express from "express";
import dotenv from "dotenv";
import { createAiHandler } from "../server/ai-security.js";
import { generateAi } from "../server/ai-provider.js";

dotenv.config();
const app = express();
app.disable("x-powered-by");
app.use(express.json({ limit: "96kb" }));
app.get("/api/health", (_req, res) => res.json({ ok: true }));
app.all("/api/chat", createAiHandler("chat", { generate: generateAi }));
app.all("/api/scan-document", createAiHandler("scan", { generate: generateAi }));
app.use((err, _req, res, _next) => {
  if (err?.type === "entity.too.large") return res.status(413).json({ error: "Request too large" });
  if (err instanceof SyntaxError) return res.status(400).json({ error: "Invalid JSON" });
  return res.status(500).json({ error: "Request failed" });
});
app.listen(Number(process.env.PORT || 5000), () => console.log("BiasLens API running"));
