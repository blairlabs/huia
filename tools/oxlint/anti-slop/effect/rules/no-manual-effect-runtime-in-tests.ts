/*
 * Adapted from T3 Code, `oxlint-plugin-t3code/rules/no-manual-effect-runtime-in-tests.ts` at
 * https://github.com/pingdotgg/t3code/tree/86534db4d3525a070589a234d660a3e0373a42ea
 *
 * MIT License
 *
 * Copyright (c) 2026 T3 Tools Inc.
 *
 * Permission is hereby granted, free of charge, to any person obtaining a copy
 * of this software and associated documentation files (the "Software"), to deal
 * in the Software without restriction, including without limitation the rights
 * to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
 * copies of the Software, and to permit persons to whom the Software is
 * furnished to do so, subject to the following conditions:
 *
 * The above copyright notice and this permission notice shall be included in all
 * copies or substantial portions of the Software.
 *
 * THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
 * IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
 * FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
 * AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
 * LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
 * OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
 * SOFTWARE.
 */
import { defineRule, type ESTree } from "vite-plus/lint/plugins";

import { isStringLiteral } from "../shared/tagged-values.ts";

const TEST_FILE_PATTERN = /\.(?:test|spec)\.[cm]?[jt]sx?$/u;
const EFFECT_RUNTIME_METHODS = new Set([
	"runCallback",
	"runCallbackWith",
	"runFork",
	"runForkWith",
	"runPromise",
	"runPromiseExit",
	"runPromiseExitWith",
	"runPromiseWith",
	"runSync",
	"runSyncExit",
	"runSyncExitWith",
	"runSyncWith",
]);

const readMaxOccurrences = (options: ReadonlyArray<unknown>): number => {
	const [first] = options;
	return typeof first === "object" &&
		first !== null &&
		"maxOccurrences" in first &&
		typeof first.maxOccurrences === "number"
		? first.maxOccurrences
		: 0;
};

const propertyName = (node: ESTree.MemberExpression): string | undefined => {
	if (node.computed) {
		return isStringLiteral(node.property) ? node.property.value : undefined;
	}
	return node.property.type === "Identifier" ? node.property.name : undefined;
};

const manualRunnerName = (
	node: ESTree.MemberExpression,
): string | undefined => {
	if (node.object.type !== "Identifier") return undefined;
	const property = propertyName(node);
	if (property === undefined) return undefined;
	const isRunner =
		(node.object.name === "Effect" && EFFECT_RUNTIME_METHODS.has(property)) ||
		(node.object.name === "ManagedRuntime" && property === "make");
	return isRunner ? `${node.object.name}.${property}` : undefined;
};

/** Oxlint rule banning `Effect.run*` and `ManagedRuntime.make` in test files, beyond the `maxOccurrences` a file is allowed to keep. */
export const noManualEffectRuntimeInTestsRule = defineRule({
	meta: {
		type: "problem",
		docs: {
			description:
				"Disallow manually creating or running Effect runtimes in tests; use @effect/vitest.",
		},
		schema: [
			{
				type: "object",
				properties: {
					maxOccurrences: {
						type: "integer",
						minimum: 0,
						description:
							"Legacy debt ceiling for this file: occurrences beyond this count are reported.",
					},
				},
				additionalProperties: false,
			},
		],
		defaultOptions: [{ maxOccurrences: 0 }],
	},
	create(context) {
		if (!TEST_FILE_PATTERN.test(context.filename)) return {};

		const allowedCount = readMaxOccurrences(context.options);
		let occurrenceCount = 0;

		return {
			MemberExpression(node) {
				const runner = manualRunnerName(node);
				if (runner === undefined) return;

				occurrenceCount++;
				if (occurrenceCount <= allowedCount) return;

				context.report({
					node,
					message: `Return the program from it.effect(...) in @effect/vitest instead of running it with ${runner}, and provide its services with Effect.provide or layer(...). Use it.live(...) when it needs the real clock.`,
				});
			},
		};
	},
});
