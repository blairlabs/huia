const SHARED_CONVEX_LIB_MODULES = new Set([
  "badge_config",
  "badge_geometry",
  "badge_template_fields",
  "cappedList",
  "checkoutAttempt",
  "color",
  "emulatorUrl",
  "eventStatus",
  "limits",
  "localAuth",
  "notificationChannels",
  "notificationContent",
  "notificationDiscord",
  "notificationEvents",
  "notificationPushover",
  "participantAnswers",
  "richTextPlainText",
  "templateVariables",
  "timeZone",
  "totpConstants",
]);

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

function pathInsideConvexDirectory(source) {
  if (source.startsWith("@/convex/")) return source.slice("@/convex/".length);

  if (!source.startsWith(".")) return null;
  const index = source.lastIndexOf("/convex/");

  return index === -1 ? null : source.slice(index + "/convex/".length);
}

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

function declaredFunctionName(node) {
  if (node.id?.name) return node.id.name;
  const parent = node.parent;

  if (parent?.type === "VariableDeclarator" && parent.id.type === "Identifier") {
    return parent.id.name;
  }

  return null;
}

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

const TS_SUPPRESSION = /^\s*(?:\*\s*)?@ts-(?:expect-error|ignore|nocheck)(?![\w-])(.*)$/su;
const FALLOW_SUPPRESSION = /^\s*fallow-ignore(?:-(?:next-line|file))?\b(.*)$/su;
const REASON = /--\s*\S/u;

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
        for (const directive of sourceCode.getDisableDirectives().directives) {
          if (directive.type === "enable" || directive.justification.trim() !== "") continue;
          context.report({
            loc: directive.node.loc,
            message: 'Say why: end the directive with "-- reason".',
          });
        }

        for (const comment of sourceCode.getAllComments()) {
          const text = commentText(comment);
          const fallow = FALLOW_SUPPRESSION.exec(text);

          if (fallow !== null) {
            if (REASON.test(fallow[1])) continue;
            context.report({
              loc: comment.loc,
              message: 'Say why: end the directive with "-- reason".',
            });

            continue;
          }

          const after = TS_SUPPRESSION.exec(text)?.[1];

          if (after === undefined || after.replace(/^[\s:-]+/u, "").trim() !== "") continue;
          context.report({
            loc: comment.loc,
            message: "Say why: write the reason after the directive.",
          });
        }
      },
    };
  },
};

const ALLOWED_COMMENT = [
  /^\/ <reference\b/u,
  /@license|\bcopyright\b|\bSPDX-License-Identifier\b/iu,
  /^\s*(?:oxlint|eslint)-(?:disable|enable)\b/u,
  /^\s*@ts-(?:expect-error|ignore|nocheck)\b/u,
  /^\s*(?:prettier-ignore|biome-ignore|fallow-ignore)\b/u,
  /^\s*@(?:vitest|jest)-environment\b/u,
];

const SAFETY_COMMENT = /^\s*SAFETY\s*:/u;
const URL = /https?:\/\/\S+/gu;
const SENTENCE_PUNCTUATION = /[.!?]/u;
const MAX_URL_LABEL_WORDS = 8;

function isUpstreamUrlComment(text) {
  const matches = [...text.matchAll(URL)];

  if (matches.length === 0) return false;

  for (const match of matches) {
    const after = text.slice(match.index + match[0].length).replaceAll(URL, " ");
    const trailing = /[.!?]+$/u.exec(match[0])?.[0] ?? "";

    if (trailing !== "" || SENTENCE_PUNCTUATION.test(after)) return false;
  }

  const label = text.replaceAll(URL, " ").trim();

  return label === "" || label.split(/\s+/u).length <= MAX_URL_LABEL_WORDS;
}

function isConstAssertion(node) {
  return (
    (node.type === "TSAsExpression" || node.type === "TSTypeAssertion") &&
    node.typeAnnotation.type === "TSTypeReference" &&
    node.typeAnnotation.typeName.type === "Identifier" &&
    node.typeAnnotation.typeName.name === "const"
  );
}

function commentText(comment) {
  if (comment.type === "Line") return comment.value;

  return comment.value.replaceAll(/^\s*\*+/gmu, "");
}

const NO_COMMENTS_MESSAGE =
  "Delete this comment. Comments are banned: keep only an upstream URL, a licence header, a tool directive, or a SAFETY justification for a type assertion.";

const noComments = {
  meta: {
    type: "suggestion",
    docs: {
      description:
        "Ban comments except upstream URLs, licence headers, tool directives, and SAFETY justifications.",
    },
  },
  create(context) {
    const { sourceCode } = context;
    const assertionLines = new Set();

    const recordAssertion = (node) => {
      assertionLines.add(node.loc.start.line);
      assertionLines.add(node.loc.end.line);
      let ancestor = node.parent;

      while (ancestor && ancestor.type !== "Program") {
        if (/(?:Statement|Declaration)$/u.test(ancestor.type)) {
          assertionLines.add(ancestor.loc.start.line);

          return;
        }

        ancestor = ancestor.parent;
      }
    };

    return {
      TSAsExpression(node) {
        if (!isConstAssertion(node)) recordAssertion(node);
      },
      TSTypeAssertion(node) {
        if (!isConstAssertion(node)) recordAssertion(node);
      },
      TSNonNullExpression(node) {
        recordAssertion(node);
      },
      "Program:exit"() {
        const comments = sourceCode.getAllComments();
        const masked = sourceCode.text.split("");

        for (const comment of comments) {
          for (let index = comment.start; index < comment.end; index += 1) {
            if (masked[index] !== "\n" && masked[index] !== "\r") masked[index] = " ";
          }
        }

        const maskedText = masked.join("");
        const commentOnlyLines = new Set();

        for (let line = 1; line <= sourceCode.lines.length; line += 1) {
          const start = sourceCode.lineStartIndices[line - 1];
          const end = sourceCode.lineStartIndices[line] ?? maskedText.length;

          if (
            sourceCode.text.slice(start, end).trim() !== "" &&
            maskedText.slice(start, end).trim() === ""
          ) {
            commentOnlyLines.add(line);
          }
        }

        const nextCodeLine = (comment) => {
          let line = comment.loc.end.line + 1;

          while (commentOnlyLines.has(line)) line += 1;

          return line;
        };

        const allowsSafety = (comment) =>
          assertionLines.has(comment.loc.end.line) || assertionLines.has(nextCodeLine(comment));

        const groups = [];

        for (const comment of comments) {
          const text = commentText(comment);

          const allowed =
            ALLOWED_COMMENT.some((pattern) => pattern.test(text)) ||
            isUpstreamUrlComment(text) ||
            (SAFETY_COMMENT.test(text) && allowsSafety(comment));

          if (allowed) continue;
          const previous = groups.at(-1)?.at(-1);

          const continues =
            comment.type === "Line" &&
            previous?.type === "Line" &&
            previous.loc.end.line === comment.loc.start.line - 1 &&
            previous.loc.start.column === comment.loc.start.column;

          if (continues) groups.at(-1).push(comment);
          else groups.push([comment]);
        }

        for (const group of groups) {
          context.report({
            loc: { start: group[0].loc.start, end: group.at(-1).loc.end },
            message: NO_COMMENTS_MESSAGE,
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
    "no-comments": noComments,
  },
};
