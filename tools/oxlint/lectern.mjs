// Local oxlint rules for repo invariants that no off-the-shelf rule covers.
// Native rules handle the rest of .oxlintrc.json. Each rule's message names the
// fix, so it is also the documentation an agent finds by searching the report.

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

// A suppression hides a rule, so the reader needs the reason the rule is wrong
// here. Directives stack: one explanation above a run of them covers each.
const SUPPRESSION_DIRECTIVE =
  /^\s*(?:\*\s*)?(?:(?:oxlint|eslint)-(?:disable|enable)|@ts-(?:expect-error|ignore|nocheck))/u;

const TS_SUPPRESSION = /^\s*(?:\*\s*)?@ts-(?:expect-error|ignore|nocheck)(?![\w-])(.*)$/su;
const EMPTY_COMMENT = /^[\s*]*$/u;
const JUSTIFICATION = /\s-{2,}\s/u;

/** One explanation covers a whole stack, above the run or on a directive in it. */
function directiveHasReason(comment) {
  if (JUSTIFICATION.test(comment.value)) return true;
  const after = TS_SUPPRESSION.exec(comment.value)?.[1];

  return after !== undefined && after.replace(/^[\s:-]+/u, "").trim() !== "";
}

const requireSuppressionReason = {
  meta: {
    type: "suggestion",
    docs: {
      description: "Require every lint or type-checker suppression to say why.",
    },
  },
  create(context) {
    const { sourceCode } = context;

    return {
      Program() {
        const comments = sourceCode.getAllComments();

        // Only a comment alone on its line can explain the line below it; a
        // trailing comment explains the code it sits on.
        const ownLineCommentsByEndLine = new Map();

        for (const comment of comments) {
          const { line, column } = comment.loc.start;

          if ((sourceCode.lines[line - 1] ?? "").slice(0, column).trim() === "") {
            ownLineCommentsByEndLine.set(comment.loc.end.line, comment);
          }
        }

        const explainedAbove = (directive) => {
          let above = ownLineCommentsByEndLine.get(directive.loc.start.line - 1);

          while (above !== undefined) {
            if (!EMPTY_COMMENT.test(above.value)) {
              if (!SUPPRESSION_DIRECTIVE.test(above.value) || directiveHasReason(above))
                return true;
            }

            above = ownLineCommentsByEndLine.get(above.loc.start.line - 1);
          }

          return false;
        };

        for (const directive of sourceCode.getDisableDirectives().directives) {
          if (directive.type === "enable" || directive.justification.trim() !== "") continue;

          if (explainedAbove(directive.node)) continue;
          context.report({
            loc: directive.node.loc,
            message:
              'Say why: end the directive with "-- reason" or put a comment on the line above.',
          });
        }

        for (const comment of comments) {
          const after = TS_SUPPRESSION.exec(comment.value)?.[1];

          if (after === undefined || after.replace(/^[\s:-]+/u, "").trim() !== "") continue;

          if (explainedAbove(comment)) continue;
          context.report({
            loc: comment.loc,
            message:
              "Say why: write the reason after the directive or in a comment on the line above.",
          });
        }
      },
    };
  },
};

const COMMENT_EXEMPTION =
  /^\s*(?:(?:oxlint|eslint)-|@ts-|prettier-ignore|biome-ignore|fallow-ignore|c8 |istanbul |#(?:end)?region|(?:TODO|FIXME|XXX|HACK)\b)/u;

const DIVIDER_START = /^[-=*#~_/+]{3}/u;
const DIVIDER_END = /[-=*#~_]{3}$/u;
const TEST_STEP = /^(?:arrange|act|assert|given|when|then)\s*[:.]?$/iu;

// `regression: #123` and `quarantine: #123` exist to carry the number.
const TEST_MARKER = /^\s*(?:regression|quarantine):/u;
const JSDOC_TYPE = /^@(?:param|returns?|type|typedef)\s+\{/u;

const COMMENTED_CODE = [
  /^(?:const|let|var) [\w${}[\]]+ = /u,
  /^import .+ from ["'].+["'];$/u,
  /^(?:await |return )?[$.\w]+\(.*\);$/u,
  /^(?:if|for|while|switch) \(.*\) \{$/u,
  /^\}(?: else \{)?/u,
];

const DECLARATION =
  /^\s*(?:export\s+)?(?:default\s+)?(?:declare\s+)?(?:async\s+)?(?:static\s+)?(?:readonly\s+)?(?:(?:const|let|var|function\*?|class|interface|type|enum)\s+)?([A-Za-z_$][\w$]*)\s*(?:[?!]\s*)?[:=(<{]/u;

const FILLER_WORDS = new Set(
  "a an the of for to in on at by with from and or is are be this that it its as get set return create new current value given whether".split(
    " ",
  ),
);

// Comments grow back as long why-blocks; past this the reason needs cutting.
const MAX_COMMENT_LINES = 4;
const LICENSE = /^!|@license|\bcopyright\b|\bSPDX-License-Identifier\b/iu;

const stem = (word) => (word.length > 3 ? word.replace(/([^s])s$/u, "$1") : word);

const words = (text) =>
  (text.toLowerCase().match(/[a-z0-9]+/gu) ?? [])
    .filter((word) => !FILLER_WORDS.has(word))
    .map(stem)
    .filter((word) => !FILLER_WORDS.has(word));

const identifierWords = (name) =>
  words(
    name.replaceAll(/([a-z0-9])([A-Z])/gu, "$1 $2").replaceAll(/([A-Z]+)([A-Z][a-z])/gu, "$1 $2"),
  );

const commentLines = (comment) =>
  comment.value
    .split("\n")
    .map((line) => line.replace(/^\s*\*?\s?/u, "").trim())
    .filter((line) => line !== "");

/** The comment only repeats the name of the declaration on the line below it. */
function restatesNextName(fileLines, lastLine, lines) {
  if (lines.some((line) => line.startsWith("@"))) return false;
  const name = DECLARATION.exec(fileLines[lastLine] ?? "")?.[1];

  if (name === undefined) return false;
  const content = words(lines.join(" "));

  if (content.length === 0 || content.length > 6) return false;
  const nameWords = new Set(identifierWords(name));

  return content.every((word) => nameWords.has(word));
}

/** Why this comment group is noise, or undefined when it says something. */
function commentProblem(fileLines, comments, lines) {
  const text = comments.map((comment) => comment.value).join("\n");

  if (
    lines.length === 0 ||
    comments.some((comment) => COMMENT_EXEMPTION.test(comment.value)) ||
    lines.some((line) => JSDOC_TYPE.test(line)) ||
    TEST_MARKER.test(text) ||
    LICENSE.test(text)
  ) {
    return undefined;
  }

  const isLine = comments[0].type === "Line";

  if (lines.some((line) => DIVIDER_START.test(line) || DIVIDER_END.test(line))) {
    return "Drop the section divider; split the file or let the code's structure show the grouping.";
  }

  if (isLine && lines.length === 1 && TEST_STEP.test(lines[0])) {
    return "Drop the test step label; the assertions say what the step is.";
  }

  if (isLine && lines.every((line) => COMMENTED_CODE.some((pattern) => pattern.test(line)))) {
    return "Delete commented-out code; git keeps the history.";
  }

  if (restatesNextName(fileLines, comments.at(-1).loc.end.line, lines)) {
    return "Drop the comment; it only repeats the name below it. Say why, or say nothing.";
  }

  if (lines.length > MAX_COMMENT_LINES) {
    return `Cut this to ${MAX_COMMENT_LINES} lines or fewer: keep the constraint, drop the background.`;
  }

  return undefined;
}

const noLowValueComments = {
  meta: {
    type: "suggestion",
    docs: {
      description: "Reject comments that only repeat the code, divide sections, or narrate tests.",
    },
  },
  create(context) {
    const { sourceCode } = context;

    return {
      Program() {
        // Consecutive `//` lines at one indent read as one comment.
        const groups = [];

        for (const comment of sourceCode.getAllComments()) {
          const previous = groups.at(-1)?.comments.at(-1);

          const continues =
            comment.type === "Line" &&
            previous?.type === "Line" &&
            previous.loc.end.line === comment.loc.start.line - 1 &&
            previous.loc.start.column === comment.loc.start.column;

          if (continues) {
            groups.at(-1).comments.push(comment);
            groups.at(-1).lines.push(...commentLines(comment));
          } else {
            groups.push({ comments: [comment], lines: commentLines(comment) });
          }
        }

        for (const { comments, lines } of groups) {
          const message = commentProblem(sourceCode.lines, comments, lines);

          if (message === undefined) continue;
          context.report({
            loc: { start: comments[0].loc.start, end: comments.at(-1).loc.end },
            message,
          });
        }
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
    "require-suppression-reason": requireSuppressionReason,
    "no-low-value-comments": noLowValueComments,
  },
};
