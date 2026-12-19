import type { ESTree } from "vite-plus/lint/plugins";

const equalityOperators = new Set(["==", "===", "!=", "!=="]);
const broadEffectCatchMethods = new Set(["catch", "catchAll", "catchIf"]);

/** Return whether `node` is an ESTree string `Literal`. */
export const isStringLiteral = (
	node: ESTree.Node | null | undefined,
): node is ESTree.StringLiteral =>
	node?.type === "Literal" && typeof node.value === "string";

const isDirectTagMember = (
	node: ESTree.Node | null | undefined,
): node is ESTree.MemberExpression =>
	node?.type === "MemberExpression" &&
	((!node.computed &&
		node.property.type === "Identifier" &&
		node.property.name === "_tag") ||
		(node.computed &&
			isStringLiteral(node.property) &&
			node.property.value === "_tag"));

/** Return the `_tag` `MemberExpression` that `node` reads via dot or string-literal bracket notation, including through an optional chain, or `undefined`. */
export const tagMember = (
	node: ESTree.Node | null | undefined,
): ESTree.MemberExpression | undefined => {
	const member = node?.type === "ChainExpression" ? node.expression : node;
	return isDirectTagMember(member) ? member : undefined;
};

/** Return the `_tag` `MemberExpression` from an equality comparison against a string literal, or `undefined`. */
export const tagMemberFromComparison = (
	node: ESTree.BinaryExpression,
): ESTree.MemberExpression | undefined => {
	if (!equalityOperators.has(node.operator)) return undefined;
	if (isStringLiteral(node.right)) return tagMember(node.left);
	if (isStringLiteral(node.left)) return tagMember(node.right);
	return undefined;
};

const isBroadEffectCatchCall = (
	node: ESTree.Node | null | undefined,
): node is ESTree.CallExpression =>
	node?.type === "CallExpression" &&
	node.callee.type === "MemberExpression" &&
	node.callee.object.type === "Identifier" &&
	node.callee.object.name === "Effect" &&
	!node.callee.computed &&
	node.callee.property.type === "Identifier" &&
	broadEffectCatchMethods.has(node.callee.property.name);

/** Return whether `node`'s nearest enclosing arrow function or function expression is an argument to `Effect.catch`, `Effect.catchAll`, or `Effect.catchIf`. */
export const isInsideBroadEffectHandler = (node: ESTree.Node): boolean => {
	let current: ESTree.Node | null | undefined = node.parent;
	while (current !== null && current !== undefined) {
		if (
			current.type === "ArrowFunctionExpression" ||
			current.type === "FunctionExpression"
		) {
			return (
				isBroadEffectCatchCall(current.parent) &&
				current.parent.arguments.includes(current)
			);
		}
		current = current.parent;
	}
	return false;
};

/** Return whether a `_tag` member expression is accessed on a `.reason` or `["reason"]` property, including a grouped optional receiver such as `(error?.reason)?._tag`. */
export const isReasonTagMember = (node: ESTree.MemberExpression): boolean => {
	const receiver =
		node.object.type === "ChainExpression" ? node.object.expression : node.object;
	return (
		receiver.type === "MemberExpression" &&
		((!receiver.computed &&
			receiver.property.type === "Identifier" &&
			receiver.property.name === "reason") ||
			(receiver.computed &&
				isStringLiteral(receiver.property) &&
				receiver.property.value === "reason"))
	);
};

/** Return the static property name of an `ObjectProperty` identifier or string literal key, or `undefined`. */
export const propertyName = (
	property: ESTree.ObjectProperty,
): string | undefined => {
	if (!property.computed && property.key.type === "Identifier") {
		return property.key.name;
	}
	if (
		property.key.type === "Literal" &&
		typeof property.key.value === "string"
	) {
		return property.key.value;
	}
	return undefined;
};

const matchPatternMethods = new Set(["when", "whenOr", "whenAnd", "not"]);

const isMatchPatternCall = (
	node: ESTree.Node | null | undefined,
): node is ESTree.CallExpression =>
	node?.type === "CallExpression" &&
	node.callee.type === "MemberExpression" &&
	node.callee.object.type === "Identifier" &&
	node.callee.object.name === "Match" &&
	!node.callee.computed &&
	node.callee.property.type === "Identifier" &&
	matchPatternMethods.has(node.callee.property.name);

/** Return whether `node` is an `ObjectExpression` inside a pattern argument of `Match.when`, `Match.whenOr`, `Match.whenAnd`, or `Match.not`, at any depth of nested object or array sub-patterns and through `as` or `satisfies` wrappers. */
export const isMatchPatternObject = (node: ESTree.ObjectExpression): boolean => {
	let pattern: ESTree.Node = node;
	let parent = node.parent;
	while (
		parent?.type === "Property" ||
		parent?.type === "ObjectExpression" ||
		parent?.type === "ArrayExpression" ||
		parent?.type === "TSAsExpression" ||
		parent?.type === "TSSatisfiesExpression"
	) {
		if (parent.type === "Property" && parent.value !== pattern) return false;
		if (
			(parent.type === "TSAsExpression" ||
				parent.type === "TSSatisfiesExpression") &&
			parent.expression !== pattern
		) {
			return false;
		}
		pattern = parent;
		parent = parent.parent;
	}
	return (
		isMatchPatternCall(parent) &&
		parent.arguments.some((argument) => argument === pattern)
	);
};
