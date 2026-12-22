/*
 * Copied from T3 Code, `oxlint-plugin-t3code/rules/prefer-effect-fn.ts` at
 * https://github.com/pingdotgg/t3code/tree/cfb602acaa2a413b151213a8ac63cd8d940965ba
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

/** Oxlint rule reporting functions whose whole body is `Effect.gen(...)`, which `Effect.fn` or `Effect.fnUntraced` replaces. */
export const preferEffectFnRule = defineRule({
  meta: {
    type: "suggestion",
    docs: {
      description: "Use Effect.fn for reusable generator-based Effect functions.",
    },
  },
  create(context) {
    const isEffectImport = (identifier: ESTree.IdentifierReference, member: string) => {
      let scope = context.sourceCode.getScope(identifier);
      while (true) {
        const variable = scope.set.get(identifier.name);
        if (variable !== undefined) {
          return variable.defs.some((def) => {
            if (def.type !== "ImportBinding" || def.parent?.type !== "ImportDeclaration") {
              return false;
            }
            const source = def.parent.source.value;
            if (source === "effect/Effect") {
              if (member === "") {
                return (
                  def.node.type === "ImportSpecifier" &&
                  (def.node.imported.type === "Identifier"
                    ? def.node.imported.name
                    : def.node.imported.value) === "gen"
                );
              }
              return def.node.type === "ImportNamespaceSpecifier";
            }
            return (
              source === "effect" &&
              def.node.type === "ImportSpecifier" &&
              (def.node.imported.type === "Identifier"
                ? def.node.imported.name
                : def.node.imported.value) === "Effect"
            );
          });
        }
        if (scope.upper === null) return false;
        scope = scope.upper;
      }
    };

    const isGeneratorCall = (expression: ESTree.Expression): boolean => {
      if (expression.type !== "CallExpression") return false;
      const callee = expression.callee;
      if (callee.type === "Identifier") return isEffectImport(callee, "");
      if (callee.type !== "MemberExpression" || callee.computed) return false;
      if (callee.property.type !== "Identifier") return false;
      if (callee.property.name === "pipe") return isGeneratorCall(callee.object);
      return (
        callee.property.name === "gen" &&
        callee.object.type === "Identifier" &&
        isEffectImport(callee.object, "gen")
      );
    };

    const check = (node: ESTree.ArrowFunctionExpression | ESTree.Function) => {
      if (node.async || node.generator) return;
      const parent = node.parent;
      if (node.type !== "FunctionDeclaration") {
        if (parent.type === "MethodDefinition") {
          if (parent.kind !== "method") return;
        } else if (parent.type === "Property") {
          if (parent.kind !== "init") return;
          const name =
            parent.key.type === "Identifier"
              ? parent.key.name
              : parent.key.type === "Literal"
                ? parent.key.value
                : undefined;
          const call = parent.parent.parent;
          if (call?.type === "CallExpression") {
            let callee = call.callee;
            while (callee.type === "CallExpression") callee = callee.callee;
            if (callee.type === "MemberExpression" && callee.property.type === "Identifier") {
              if (
                ["catchTags", "match", "matchEffect", "matchCauseEffect"].includes(
                  callee.property.name,
                ) ||
                (name === "defaultValue" && callee.property.name === "Reference")
              ) {
                return;
              }
            }
          }
        } else if (parent.type !== "VariableDeclarator" && parent.type !== "PropertyDefinition") {
          return;
        }
      }
      const body = node.body;
      if (body === null) return;
      let expression: ESTree.Expression | null;
      if (body.type === "BlockStatement") {
        if (body.body.length !== 1 || body.body[0]?.type !== "ReturnStatement") return;
        expression = body.body[0].argument;
      } else {
        expression = body;
      }
      if (expression === null || !isGeneratorCall(expression)) return;
      context.report({
        node,
        message:
          'Replace this Effect.gen wrapper with Effect.fnUntraced(function* () { ... }), or Effect.fn("name") where a tracing span is useful. Keep Effect.gen for inline programs.',
      });
    };

    return {
      ArrowFunctionExpression: check,
      FunctionExpression: check,
      FunctionDeclaration: check,
    };
  },
});
