import { openai } from "@ai-sdk/openai";
import { defineAgent } from "eve";

import { CURATOR_MODEL } from "../shared/edition";

export default defineAgent({
  model: openai.responses(CURATOR_MODEL),
  reasoning: "high",
  // Only the editorial tools and the style guide belong on the scheduled desk.
  defaultTools: false,
  limits: {
    sessionUsage: ({ window }) => window.inputTokens >= 160_000 || window.outputTokens >= 12_000,
    sessionTimeoutMs: 2 * 60 * 60 * 1_000,
  },
});
