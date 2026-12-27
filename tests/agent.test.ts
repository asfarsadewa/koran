import { describe, expect, it } from "vitest";

import agent from "../agent/agent";

describe("Eve editorial agent", () => {
  it("uses GPT-6.2 Sol through the OpenAI Responses API", () => {
    expect(agent.model).toMatchObject({ provider: "openai.responses", modelId: "gpt-6.2-sol" });
    expect(agent.reasoning).toBe("high");
    expect(agent.defaultTools).toBe(false);
  });

  it("stops at either token limit, including cached input in the usage window", () => {
    function reachedLimit(inputTokens: number, outputTokens: number) {
      const usage = { inputTokens, outputTokens, cacheReadTokens: 1_000, cacheWriteTokens: 0 };
      return agent.limits.sessionUsage({ window: usage, total: usage });
    }

    expect(reachedLimit(159_999, 11_999)).toBe(false);
    expect(reachedLimit(160_000, 1_000)).toBe(true);
    expect(reachedLimit(10_000, 12_000)).toBe(true);
  });
});
