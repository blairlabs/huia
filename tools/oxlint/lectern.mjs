// Local oxlint rules for repo invariants that no off-the-shelf rule covers.
//
// Native rules handle the rest of .oxlintrc.json. These four cover gaps:
// - shared-module-purity: native no-restricted-imports cannot express the
//   convex/lib allowlist precisely (it misses `@/convex/schema` and arbitrary
//   `./sibling` imports).
// - render-pure: only a syntax rule that knows render bodies can ban browser
//   globals there while allowing them in effects and handlers.
// - link-not-button: native react/forbid-component-props sees `href` and `to`
//   but not `<Button render={<Link />}>`.
// - single-email-path: native no-restricted-properties matches the `resend`
//   identifier, not an alias or `ctx.resend`.

// Convex modules that src/ may import as values. They are bundled into the
// browser, so each must stay free of server-only imports. Keep the list short
// and add a module only after checking it imports nothing server-only.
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
  "timeZone",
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

const EMAIL_METHODS = new Set(["sendEmail", "sendEmailManually"]);

const posixPath = (context) => context.filename.replaceAll("\\", "/");

function isTypeOnlyImport(node) {
  if (node.importKind === "type") return true;

  return (
    node.specifiers.length > 0 &&
    node.specifiers.every((specifier) => specifier.importKind === "type")
  );
}

/** The path inside the convex/ directory an import points at, or null for other packages. */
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

const sharedModulePurity = {
  meta: {
    type: "problem",
    docs: {
      description:
        "Shared convex/lib modules may import only allowlisted server-free modules, because src/ bundles them.",
    },
  },
  create(context) {
    const path = posixPath(context);
    const libModule = /(?:^|\/)convex\/lib\/([^/]+)\.tsx?$/.exec(path)?.[1];

    if (libModule === undefined || !SHARED_CONVEX_LIB_MODULES.has(libModule)) return {};

    const checkSource = (node, source, verb) => {
      if (SERVER_ONLY_IMPORT.test(source)) {
        context.report({
          node,
          message: `convex/lib/${libModule} is imported by src/, so it must not ${verb} "${source}" (server-only). Move the shared part into a server-free module or use a type-only import.`,
        });

        return;
      }

      const sibling = convexLibModuleName(source) ?? /^\.\/([^/]+)$/.exec(source)?.[1];

      if (sibling !== undefined) {
        if (SHARED_CONVEX_LIB_MODULES.has(sibling)) return;
      } else {
        const insideConvex = pathInsideConvexDirectory(source);

        if (insideConvex === null || insideConvex.startsWith("_generated/")) return;
      }

      context.report({
        node,
        message: `convex/lib/${libModule} is imported by src/, so it may ${verb} only allowlisted convex/lib modules, not "${source}". Add the module to SHARED_CONVEX_LIB_MODULES in tools/oxlint/lectern.mjs after checking it is server-free.`,
      });
    };

    return {
      ImportDeclaration(node) {
        if (isTypeOnlyImport(node)) return;
        const source = node.source.value;

        if (typeof source === "string") checkSource(node, source, "import");
      },
      ExportNamedDeclaration(node) {
        if (node.exportKind === "type" || node.source === null) return;
        const source = node.source.value;

        if (typeof source === "string") checkSource(node, source, "re-export");
      },
      ExportAllDeclaration(node) {
        if (node.exportKind === "type") return;
        const source = node.source.value;

        if (typeof source === "string") checkSource(node, source, "re-export");
      },
      ImportExpression(node) {
        if (node.source.type !== "Literal" || typeof node.source.value !== "string") return;
        checkSource(node, node.source.value, "import");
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
        "Browser globals belong in effects, handlers or state, not in a render body, or the server and first client render can differ.",
    },
  },
  create(context) {
    const functionStack = [];

    const inRenderBody = () => {
      const current = functionStack.at(-1);

      return current !== undefined && current.isRender;
    };

    const enterFunction = (node) => {
      const name = declaredFunctionName(node);
      // An anonymous default export in a React app is the file's component.
      const isAnonymousDefault = name === null && node.parent?.type === "ExportDefaultDeclaration";
      functionStack.push({ isRender: isComponentOrHookName(name) || isAnonymousDefault });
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

        if (!context.sourceCode.isGlobalReference(node)) return;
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
    };
  },
};

const linkNotButton = {
  meta: {
    type: "problem",
    docs: {
      description: "A link styled as a button is <Link className={cn(buttonVariants({}))}>.",
    },
  },
  create(context) {
    return {
      JSXAttribute(node) {
        if (node.name?.name !== "render" || node.value?.type !== "JSXExpressionContainer") return;
        const element = node.parent;

        if (element?.name?.name !== "Button") return;
        const rendered = node.value.expression;
        const tag = rendered?.type === "JSXElement" ? rendered.openingElement.name?.name : null;

        if (tag !== "Link" && tag !== "a") return;
        context.report({
          node,
          message: `<Button render={<${tag} />}> is a link styled as a button. Use <${tag} className={cn(buttonVariants({}))}> instead.`,
        });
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
    if (/(?:^|\/)convex\/lib\/resend\.ts$/.test(posixPath(context))) return {};

    return {
      CallExpression(node) {
        const callee = node.callee;

        if (callee.type !== "MemberExpression" || callee.computed) return;

        if (!EMAIL_METHODS.has(callee.property?.name)) return;
        context.report({
          node,
          message:
            "Send email through sendEmail in convex/lib/resend.ts, which handles the dev outbox and idempotency. Calling a send method on another object bypasses both.",
        });
      },
    };
  },
};

export default {
  meta: { name: "lectern" },
  rules: {
    "shared-module-purity": sharedModulePurity,
    "render-pure": renderPure,
    "link-not-button": linkNotButton,
    "single-email-path": singleEmailPath,
  },
};
