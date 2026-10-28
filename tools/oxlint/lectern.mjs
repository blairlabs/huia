// Local oxlint plugin: Lectern's repo invariants that no off-the-shelf rule covers.
//
// Every rule is syntax-only (plain ESTree plus the file path), so none needs
// type information. Scoping to a directory lives in .oxlintrc.json overrides,
// except `shared-module-purity`, which needs both sides of the src/convex
// boundary and so reads the path itself. Tests: tools/oxlint/lectern.test.ts.

// Convex modules that src/ may import as values. They are bundled into the
// browser, so each must stay free of server-only imports. Keep the list short
// and add a module only after checking it imports nothing from SERVER_ONLY_IMPORT.
const SHARED_CONVEX_LIB_MODULES = new Set([
  "badge_config",
  "badge_geometry",
  "badge_template_fields",
  "cappedList",
  "checkoutAttempt",
  "color", // imported by badge_config
  "emulatorUrl",
  "eventStatus",
  "limits",
  "localAuth",
  "participantAnswers",
  "richTextPlainText",
  "templateVariables",
  "totpConstants",
]);

// Value imports a shared module must not make: they pull the Convex server
// runtime, Node built-ins, or function modules into the browser bundle.
const SERVER_ONLY_IMPORT =
  /^(?:convex\/server|node:.*|(?:.*\/)?_generated\/(?:server|api)|(?:\.\/|@\/convex\/lib\/)auth|\.\.\/(?!_generated\/dataModel$).*)$/;

const BROWSER_GLOBALS = new Set([
  "window",
  "document",
  "navigator",
  "localStorage",
  "sessionStorage",
]);

const LOCALE_METHODS = new Set(["toLocaleString", "toLocaleDateString", "toLocaleTimeString"]);

const posixPath = (context) => context.filename.replaceAll("\\", "/");

function isTypeOnlyImport(node) {
  if (node.importKind === "type") return true;
  return (
    node.specifiers.length > 0 &&
    node.specifiers.every((specifier) => specifier.importKind === "type")
  );
}

/** The path inside the convex/ directory an import points at, or null for other packages (convex/react is one). */
function pathInsideConvexDirectory(source) {
  if (source.startsWith("@/convex/")) return source.slice("@/convex/".length);
  if (!source.startsWith(".")) return null;
  const index = source.lastIndexOf("/convex/");
  return index === -1 ? null : source.slice(index + "/convex/".length);
}

/** The `convex/lib` module name an import source points at, or null. */
function convexLibModuleName(source) {
  return /^lib\/([^/]+)$/.exec(pathInsideConvexDirectory(source) ?? "")?.[1] ?? null;
}

const convexTypedPatch = {
  meta: {
    type: "problem",
    docs: {
      description:
        "Disallow Record<string, unknown> in Convex code: type a patch as Partial<Doc<table>>.",
    },
  },
  create(context) {
    return {
      TSTypeReference(node) {
        if (node.typeName?.name !== "Record") return;
        const args = (node.typeArguments ?? node.typeParameters)?.params ?? [];
        if (args[0]?.type !== "TSStringKeyword" || args[1]?.type !== "TSUnknownKeyword") return;
        context.report({
          node,
          message:
            'Record<string, unknown> accepts any key and value, so a typo in a ctx.db.patch compiles and fails at runtime. Type it as Partial<Doc<"table">>.',
        });
      },
    };
  },
};

const sharedModulePurity = {
  meta: {
    type: "problem",
    docs: {
      description:
        "src/ imports values only from the allowlisted convex/lib modules, and those modules stay free of server-only imports.",
    },
  },
  create(context) {
    const path = posixPath(context);
    const libModule = /(?:^|\/)convex\/lib\/([^/]+)\.tsx?$/.exec(path)?.[1];
    const isSharedModule = libModule !== undefined && SHARED_CONVEX_LIB_MODULES.has(libModule);
    const isBrowserSource = /(?:^|\/)src\//.test(path);
    if (!isSharedModule && !isBrowserSource) return {};

    return {
      ImportDeclaration(node) {
        if (isTypeOnlyImport(node)) return;
        const source = node.source.value;
        if (typeof source !== "string") return;

        if (isSharedModule && SERVER_ONLY_IMPORT.test(source)) {
          context.report({
            node,
            message: `convex/lib/${libModule} is imported by src/, so it must not import "${source}" (server-only). Move the shared part into a server-free module or use "import type".`,
          });
        } else if (isSharedModule) {
          const sibling = convexLibModuleName(source) ?? /^\.\/([^/]+)$/.exec(source)?.[1];
          if (sibling && !SHARED_CONVEX_LIB_MODULES.has(sibling)) {
            context.report({
              node,
              message: `convex/lib/${libModule} is imported by src/, so it may only import allowlisted modules, not "${source}". Add ${sibling} to SHARED_CONVEX_LIB_MODULES in tools/oxlint/lectern.mjs after checking it is server-free.`,
            });
          }
        } else if (isBrowserSource) {
          const insideConvex = pathInsideConvexDirectory(source);
          if (insideConvex === null || insideConvex.startsWith("_generated/")) return;
          const module = convexLibModuleName(source);
          if (module && SHARED_CONVEX_LIB_MODULES.has(module)) return;
          context.report({
            node,
            message: `src/ may import values only from the shared convex/lib modules and convex/_generated, not "${source}". Use "import type", or add a server-free module to SHARED_CONVEX_LIB_MODULES in tools/oxlint/lectern.mjs.`,
          });
        }
      },
    };
  },
};

const formatViaLib = {
  meta: {
    type: "problem",
    docs: {
      description: "Format dates, numbers and prices through src/lib/format.ts.",
    },
  },
  create(context) {
    const message =
      "Format through src/lib/format.ts (APP_LOCALE, shared Intl formatters). Add a helper there instead of formatting inline.";
    return {
      NewExpression(node) {
        if (node.callee.type === "MemberExpression" && node.callee.object?.name === "Intl") {
          context.report({ node, message });
        }
      },
      CallExpression(node) {
        const callee = node.callee;
        if (callee.type !== "MemberExpression") return;
        if (callee.object?.name === "Intl" || LOCALE_METHODS.has(callee.property?.name)) {
          context.report({ node, message });
        }
      },
    };
  },
};

const linkNotButton = {
  meta: {
    type: "problem",
    docs: {
      description:
        "A link styled as a button is <Link className={cn(buttonVariants({}))}>, never <Button>; Base UI has no asChild.",
    },
  },
  create(context) {
    return {
      JSXAttribute(node) {
        const name = node.name?.name;
        const element = node.parent;
        if (name === "asChild") {
          context.report({
            node,
            message: "Base UI uses render props, not asChild. Pass render={<Element />} instead.",
          });
          return;
        }
        if (element?.name?.name !== "Button") return;

        if (name === "href" || name === "to") {
          context.report({
            node,
            message:
              "A link styled as a button uses <Link className={cn(buttonVariants({}))}>, not <Button>.",
          });
        } else if (name === "render" && node.value?.type === "JSXExpressionContainer") {
          const rendered = node.value.expression;
          const tag = rendered?.type === "JSXElement" ? rendered.openingElement.name?.name : null;
          if (tag === "Link" || tag === "a") {
            context.report({
              node,
              message: `<Button render={<${tag} />}> is a link styled as a button. Use <${tag} className={cn(buttonVariants({}))}> instead.`,
            });
          }
        }
      },
    };
  },
};

const singleEmailPath = {
  meta: {
    type: "problem",
    docs: {
      description: "All email is sent through sendEmail in convex/lib/resend.ts.",
    },
  },
  create(context) {
    return {
      CallExpression(node) {
        const callee = node.callee;
        if (
          callee.type === "MemberExpression" &&
          callee.object?.name === "resend" &&
          callee.property?.name === "sendEmail"
        ) {
          context.report({
            node,
            message:
              "Send email through sendEmail in convex/lib/resend.ts, which handles the dev outbox and idempotency. resend.sendEmail bypasses both.",
          });
        }
      },
    };
  },
};

function isComponentOrHookName(name) {
  return typeof name === "string" && /^(?:[A-Z]|use[A-Z0-9])/.test(name);
}

/** The name a function is declared under: `function Name`, `const Name = () =>`, or null. */
function declaredFunctionName(node) {
  if (node.id?.name) return node.id.name;
  const parent = node.parent;
  if (parent?.type === "VariableDeclarator" && parent.id.type === "Identifier") {
    return parent.id.name;
  }
  return null;
}

// Limitation: only code that runs directly in a component or hook body is
// checked. Nested functions (effects, handlers, lazy initialisers) are skipped,
// as are components wrapped inline in memo()/forwardRef().
const renderPure = {
  meta: {
    type: "suggestion",
    docs: {
      description:
        "Browser globals, Date.now() and Math.random() belong in effects, handlers or state, not in a render body.",
    },
  },
  create(context) {
    const functionStack = [];
    const inRenderBody = () => {
      const current = functionStack.at(-1);
      return current !== undefined && current.isRender;
    };
    const enterFunction = (node) => {
      functionStack.push({ isRender: isComponentOrHookName(declaredFunctionName(node)) });
    };
    const exitFunction = () => {
      functionStack.pop();
    };

    return {
      FunctionDeclaration: enterFunction,
      "FunctionDeclaration:exit": exitFunction,
      FunctionExpression: enterFunction,
      "FunctionExpression:exit": exitFunction,
      ArrowFunctionExpression: enterFunction,
      "ArrowFunctionExpression:exit": exitFunction,

      Identifier(node) {
        if (!inRenderBody() || !BROWSER_GLOBALS.has(node.name)) return;
        const parent = node.parent;
        if (parent.type.startsWith("TS")) return;
        if (parent.type === "MemberExpression" && parent.property === node && !parent.computed) {
          return;
        }
        if (parent.type === "Property" && parent.key === node && !parent.computed) return;
        if (parent.type === "UnaryExpression" && parent.operator === "typeof") return;
        if (parent.type === "VariableDeclarator" && parent.id === node) return;
        context.report({
          node,
          message: `\`${node.name}\` is read during render, so the server and the first client render can differ. Read it in an effect, an event handler, a lazy useState initialiser or useSyncExternalStore.`,
        });
      },

      CallExpression(node) {
        if (!inRenderBody()) return;
        const callee = node.callee;
        if (callee.type !== "MemberExpression") return;
        const call = `${callee.object?.name}.${callee.property?.name}`;
        if (call === "Date.now" || call === "Math.random") {
          context.report({
            node,
            message: `${call}() is impure, so it changes on every render. Call it in an effect, an event handler or a lazy useState initialiser.`,
          });
        }
      },
    };
  },
};

export default {
  meta: { name: "lectern" },
  rules: {
    "convex-typed-patch": convexTypedPatch,
    "shared-module-purity": sharedModulePurity,
    "format-via-lib": formatViaLib,
    "link-not-button": linkNotButton,
    "single-email-path": singleEmailPath,
    "render-pure": renderPure,
  },
};
