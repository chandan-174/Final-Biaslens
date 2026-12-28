import { createAiHandler } from "../server/ai-security.js";
import { generateAi } from "../server/ai-provider.js";
export default createAiHandler("chat", { generate: generateAi });
