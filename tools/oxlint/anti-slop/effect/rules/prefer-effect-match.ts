import { defineRule, type ESTree } from "vite-plus/lint/plugins";

const equalityOperators = new Set(["==", "===", "!=", "!=="]);

const configuredIgnoredProperties = (option: unknown): ReadonlySet<string> => {
	if (
		typeof option !== "object" ||
		option === null ||
		!("ignoredProperties" in option) ||
		!Array.isArray(option.ignoredProperties)
	) {
		return new Set();
	}
	return new Set(
		option.ignoredProperties.filter(
			(name): name is string => typeof name === "string",
		),
	);
};

const memberPropertyName = (node: ESTree.Node): string | undefined => {
	const member = node.type === "ChainExpression" ? node.expression : node;
	if (member.type !== "MemberExpression") return undefined;
	if (!member.computed && member.property.type === "Identifier") {
		return member.property.name;
	}
	if (
		member.property.type === "Literal" &&
		typeof member.property.value === "string"
	) {
		return member.property.value;
	}
	return undefined;
};

/** Oxlint rule preferring `Match` from Effect over chained literal ternaries on the same expression. */
export const preferEffectMatchRule = defineRule({
	meta: {
		type: "problem",
		docs: {
			description:
				"Use Match from Effect for chained literal ternaries over the same value.",
		},
		messages: {
			preferMatch:
				"Use Match from Effect instead of a chained literal ternary.",
		},
		schema: [
			{
				type: "object",
				properties: {
					ignoredProperties: {
						type: "array",
						items: { type: "string", minLength: 1 },
						uniqueItems: true,
					},
				},
				additionalProperties: false,
			},
		],
		defaultOptions: [{ ignoredProperties: [] }],
	},
	createOnce(context) {
		const isLiteral = (node: ESTree.Node): boolean =>
			node.type === "Literal" ||
			(node.type === "TemplateLiteral" && node.expressions.length === 0);

		const comparedNode = (node: ESTree.Expression): ESTree.Node | undefined => {
			if (
				node.type !== "BinaryExpression" ||
				!equalityOperators.has(node.operator)
			) {
				return undefined;
			}
			if (isLiteral(node.left)) return node.right;
			if (isLiteral(node.right)) return node.left;
			return undefined;
		};

		const comparedValue = (node: ESTree.Expression): string | undefined => {
			const compared = comparedNode(node);
			return compared === undefined
				? undefined
				: context.sourceCode.getText(compared);
		};

		return {
			ConditionalExpression(node) {
				if (node.parent?.type === "ConditionalExpression") return;
				const compared = comparedNode(node.test);
				if (compared === undefined) return;
				const property = memberPropertyName(compared);
				if (
					property !== undefined &&
					configuredIgnoredProperties(context.options?.[0]).has(property)
				) {
					return;
				}
				const value = context.sourceCode.getText(compared);

				let alternate = node.alternate;
				let literalChecks = 1;
				while (alternate.type === "ConditionalExpression") {
					if (comparedValue(alternate.test) !== value) return;
					literalChecks += 1;
					alternate = alternate.alternate;
				}

				if (literalChecks > 1) {
					context.report({ node, messageId: "preferMatch" });
				}
			},
		};
	},
});
