import { OpenAiClient, OpenAiLanguageModel } from "@effect/ai-openai";
import { TypeSafeClient, TypeSafeDecisionModel } from "@effect/ai-typesafe";
import { Config, Layer } from "effect";
import type { TraitsConfig } from "traits";

/** Traits configuration defining excluded generated paths and AI model layers for rule verification. */
export default {
  excludes: [
    "convex/_generated",
    "convex/betterAuth/_generated",
    ".repos",
    "src/routeTree.gen.ts",
    "pnpm-lock.yaml",
    "site/pnpm-lock.yaml",
    "skills-lock.json",
  ],
  layerDecisionModel: TypeSafeDecisionModel.layer({ model: "jev-latest" }).pipe(
    Layer.provide(TypeSafeClient.layerConfig()),
  ),
  layerLanguageModel: OpenAiLanguageModel.layer({
    model: "gpt-6.2-sol",
    config: { strictJsonSchema: true, reasoning: { effort: "low" } },
  }).pipe(Layer.provide(OpenAiClient.layerConfig({ apiKey: Config.Redacted("OPENAI_API_KEY") }))),
} satisfies TraitsConfig;
