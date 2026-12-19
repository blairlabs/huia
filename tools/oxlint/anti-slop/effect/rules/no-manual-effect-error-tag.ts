import { defineRule } from "vite-plus/lint/plugins";

import {
	isInsideBroadEffectHandler,
	isReasonTagMember,
	tagMember,
	tagMemberFromComparison,
} from "../shared/tagged-values.ts";

/** Oxlint rule banning manual `_tag` comparisons or switches inside broad `Effect` catch handlers. */
export const noManualEffectErrorTagRule = defineRule({
	meta: {
		type: "problem",
		docs: {
			description:
				"Use Effect tagged error handlers instead of manually branching on `_tag` in a catch handler.",
		},
		messages: {
			tag: "Use Effect.catchTag or Effect.catchTags instead of manually discriminating a tagged error in a broad Effect catch handler.",
			reason:
				"Use Effect.catchReason or Effect.catchReasons instead of manually discriminating a tagged `reason` in a broad Effect catch handler.",
		},
	},
	createOnce(context) {
		return {
			BinaryExpression(node) {
				const comparedTag = tagMemberFromComparison(node);
				if (
					comparedTag === undefined ||
					!isInsideBroadEffectHandler(node)
				) {
					return;
				}
				context.report({
					node,
					messageId: isReasonTagMember(comparedTag) ? "reason" : "tag",
				});
			},
			SwitchStatement(node) {
				const discriminant = tagMember(node.discriminant);
				if (
					discriminant === undefined ||
					!isInsideBroadEffectHandler(node)
				) {
					return;
				}
				context.report({
					node,
					messageId: isReasonTagMember(discriminant) ? "reason" : "tag",
				});
			},
		};
	},
});
