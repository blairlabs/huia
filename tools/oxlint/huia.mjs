const SHARED_FILE_PATH = /(?:^|\/)shared\/(?:[^/]+\/)*[^/]+\.tsx?$/;
const SERVER_PACKAGE = /^(?:node:|@convex-dev\/|stripe(?:\/|$)|resend(?:\/|$))/;
const TYPE_ONLY_CONVEX_IMPORT = /^(?:convex\/(?:_generated|lib)\/|@\/convex\/)/;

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
  if (node.type !== "ImportDeclaration") return false;

  if (node.importKind === "type") return true;

  return (
    node.specifiers.length > 0 &&
    node.specifiers.every((specifier) => specifier.importKind === "type")
  );
}

function resolveRelativePath(filePath, source) {
  const segments = filePath.split("/").slice(0, -1);

  for (const segment of source.split("/")) {
    if (segment === "" || segment === ".") continue;

    if (segment === "..") segments.pop();
    else segments.push(segment);
  }

  return segments.join("/");
}

const sharedModulePurity = {
  meta: {
    type: "problem",
    docs: {
      description:
        "shared/ is bundled into both the browser and the Convex backend, so it may import only server-free code.",
    },
  },
  create(context) {
    const path = posixPath(context);

    const matched = SHARED_FILE_PATH.exec(path);

    if (matched === null) return {};

    const rest = path.slice(matched.index);
    const sharedRoot = `${path.slice(0, matched.index)}${rest.startsWith("/") ? "/" : ""}shared/`;

    const pointsAtTypeOnlyConvex = (source) =>
      TYPE_ONLY_CONVEX_IMPORT.test(source) ||
      (source.startsWith(".") && /(?:^|\/)convex\//.test(resolveRelativePath(path, source)));

    const isAllowed = (source) => {
      if (!source.startsWith(".")) {
        if (source.startsWith("@/")) return source.startsWith("@/shared/");

        if (source.startsWith("convex/")) return source === "convex/values";

        return !SERVER_PACKAGE.test(source);
      }

      return resolveRelativePath(path, source).startsWith(sharedRoot);
    };

    const check = (node, source, verb) => {
      if (isAllowed(source)) return;

      if (isTypeOnlyImport(node) && pointsAtTypeOnlyConvex(source)) return;
      context.report({
        node,
        message: `shared/ is bundled into the browser and the Convex backend, so it must not ${verb} "${source}". Keep shared code server-free in shared/, or make it a type-only import.`,
      });
    };

    return {
      ImportDeclaration(node) {
        const source = node.source.value;

        if (typeof source === "string") check(node, source, "import");
      },
      ExportNamedDeclaration(node) {
        if (node.exportKind === "type" || node.source === null) return;
        const source = node.source.value;

        if (typeof source === "string") check(node, source, "re-export");
      },
      ExportAllDeclaration(node) {
        if (node.exportKind === "type") return;
        const source = node.source.value;

        if (typeof source === "string") check(node, source, "re-export");
      },
      ImportExpression(node) {
        if (node.source.type !== "Literal" || typeof node.source.value !== "string") return;
        check(node, node.source.value, "import");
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

const GENERATED_SERVER_SOURCE = /(?:^|\/)_generated\/server(?:\.[cm]?[jt]s)?$/u;
const RAW_CONVEX_BUILDERS = new Set(["query", "mutation", "action"]);
const FUNCTION_BUILDERS_PATH = /(?:^|\/)convex\/lib\/functions\.ts$/u;

const GUARDED_BUILDERS_FIX =
  'Use a guarded builder from "@/convex/lib/functions" (memberQuery, memberMutation, zMemberMutation, memberAction, userMutation, zUserMutation, authenticatedMutation, ticketQuery, ticketAction, verifiedSubmissionAction, publicQuery, publicMutation, publicAction, localDevQuery or localDevMutation)';

function importedSpecifierName(node) {
  return node.type === "Identifier" ? node.name : node.value;
}

const noRawConvexFunctions = {
  meta: {
    type: "problem",
    docs: {
      description:
        "Public Convex functions must use guarded builders from convex/lib/functions.ts instead of raw query, mutation or action from _generated/server.",
    },
  },
  create(context) {
    if (FUNCTION_BUILDERS_PATH.test(posixPath(context))) return {};

    return {
      ImportDeclaration(node) {
        if (isTypeOnlyImport(node)) return;

        if (
          typeof node.source.value !== "string" ||
          !GENERATED_SERVER_SOURCE.test(node.source.value)
        ) {
          return;
        }

        for (const specifier of node.specifiers) {
          if (specifier.type === "ImportNamespaceSpecifier") {
            context.report({
              node: specifier,
              message: `${GUARDED_BUILDERS_FIX} instead of a namespace import of _generated/server, which exposes raw \`query\`, \`mutation\` and \`action\`. Import internal builders, \`httpAction\`, \`env\` or types explicitly.`,
            });
            continue;
          }

          if (specifier.type !== "ImportSpecifier" || specifier.importKind === "type") continue;

          const name = importedSpecifierName(specifier.imported);

          if (!RAW_CONVEX_BUILDERS.has(name)) continue;

          context.report({
            node: specifier,
            message: `${GUARDED_BUILDERS_FIX} instead of raw \`${name}\` from _generated/server.`,
          });
        }
      },
      ExportNamedDeclaration(node) {
        if (node.exportKind === "type" || node.source === null) return;

        if (
          typeof node.source.value !== "string" ||
          !GENERATED_SERVER_SOURCE.test(node.source.value)
        ) {
          return;
        }

        for (const specifier of node.specifiers) {
          if (specifier.exportKind === "type") continue;

          const name = importedSpecifierName(specifier.local);

          if (!RAW_CONVEX_BUILDERS.has(name)) continue;

          context.report({
            node: specifier,
            message: `${GUARDED_BUILDERS_FIX} instead of re-exporting raw \`${name}\` from _generated/server.`,
          });
        }
      },
      ExportAllDeclaration(node) {
        if (node.exportKind === "type") return;

        if (
          typeof node.source.value !== "string" ||
          !GENERATED_SERVER_SOURCE.test(node.source.value)
        ) {
          return;
        }

        context.report({
          node,
          message: `${GUARDED_BUILDERS_FIX} instead of re-exporting all of _generated/server, which exposes raw \`query\`, \`mutation\` and \`action\`.`,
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
  /^\s*vp migrate:/u,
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

function isDocComment(comment) {
  return comment.type === "Block" && comment.value.startsWith("*");
}

function commentText(comment) {
  if (comment.type === "Line") return comment.value;

  return comment.value.replaceAll(/^\s*\*+/gmu, "");
}

const NO_COMMENTS_MESSAGE =
  "Delete this comment or make it a /** JSDoc */ block. Other comments are banned: keep only an upstream URL, a licence header, a tool directive, or a SAFETY justification for a type assertion.";

const noComments = {
  meta: {
    type: "suggestion",
    docs: {
      description:
        "Ban comments except JSDoc blocks, upstream URLs, licence headers, tool directives, and SAFETY justifications.",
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
            isDocComment(comment) ||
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

const ROUTE_MAX_LINES = 160;

function lineCount(text) {
  const lines = text.split(/\r\n|[\r\n\u2028\u2029]/u);

  if (lines.at(-1) === "") lines.pop();

  return lines.length;
}

const routeMaxLines = {
  meta: {
    type: "suggestion",
    docs: {
      description:
        "A route file holds createFileRoute and its config, not a page body, so it stays at or under 160 lines.",
    },
  },
  create(context) {
    const { sourceCode } = context;

    return {
      Program(node) {
        const count = lineCount(sourceCode.text);

        if (count <= ROUTE_MAX_LINES) return;
        context.report({
          node,
          loc: { line: ROUTE_MAX_LINES + 1, column: 0 },
          message: `This route file is ${count} lines. Keep it at or under ${ROUTE_MAX_LINES}: move the page body into src/features/<domain>/ and render it from the route.`,
        });
      },
    };
  },
};

const TEXT_VARIANTS = [
  { variant: "display", element: "h1", classes: ["text-3xl", "font-semibold", "tracking-tight"] },
  { variant: "title", element: "h1", classes: ["text-2xl", "font-semibold", "tracking-tight"] },
  { variant: "heading", element: "h2", classes: ["text-xl", "font-semibold", "tracking-tight"] },
  { variant: "subheading", element: "h3", classes: ["text-lg", "font-semibold", "tracking-tight"] },
  { variant: "muted", element: "p", classes: ["text-sm", "text-muted-foreground"] },
  { variant: "caption", element: "p", classes: ["text-xs", "text-muted-foreground"] },
];

const TEXT_ELEMENTS = new Set(["p", "span", "h1", "h2", "h3"]);
const ROW_GAPS = new Set(["0", "1", "2", "3", "4", "6", "8"]);
const ROW_EXCLUDED_CLASSES = ["flex-col", "flex-col-reverse", "justify-center"];

function staticClassNames(openingElement) {
  const attribute = openingElement.attributes.find(
    (candidate) => candidate.type === "JSXAttribute" && candidate.name.name === "className",
  );

  if (attribute?.value?.type !== "Literal" || typeof attribute.value.value !== "string") {
    return null;
  }

  return new Set(attribute.value.value.split(/\s+/u));
}

function rowGapProp(classNames) {
  const gap = [...classNames].find((name) => name.startsWith("gap-"));

  if (gap === undefined) return " gap={0}";
  const size = gap.slice(4);

  return ROW_GAPS.has(size) ? ` gap={${size}}` : "";
}

const textAndRowPrimitives = {
  meta: {
    type: "suggestion",
    docs: {
      description:
        "Text and rows come from the shared kit, so typography and spacing stay consistent: <Text> from @/components/text and <Row> from @/components/layout.",
    },
  },
  create(context) {
    return {
      JSXOpeningElement(node) {
        if (node.name.type !== "JSXIdentifier") return;
        const tag = node.name.name;

        if (tag !== "div" && !TEXT_ELEMENTS.has(tag)) return;
        const classNames = staticClassNames(node);

        if (classNames === null) return;

        if (TEXT_ELEMENTS.has(tag)) {
          const match = TEXT_VARIANTS.find(({ classes }) =>
            classes.every((name) => classNames.has(name)),
          );

          if (match === undefined) return;
          const as = match.element === tag ? "" : ` as="${tag}"`;
          context.report({
            node,
            message: `This <${tag}> repeats the ${match.variant} text style. Render <Text variant="${match.variant}"${as}> from "@/components/text" and keep only the extra classes in className.`,
          });

          return;
        }

        const isRow =
          classNames.has("flex") &&
          classNames.has("items-center") &&
          !ROW_EXCLUDED_CLASSES.some((name) => classNames.has(name));

        if (!isRow) return;
        context.report({
          node,
          message: `This <div> lays out a row. Render <Row${rowGapProp(classNames)}> from "@/components/layout" and keep only the extra classes in className.`,
        });
      },
    };
  },
};

const NUMBER_COERCIONS = new Set(["Number", "parseFloat", "parseInt"]);

function numberCoercionName(callee) {
  if (callee.type === "Identifier") return NUMBER_COERCIONS.has(callee.name) ? callee.name : null;

  if (
    callee.type === "MemberExpression" &&
    !callee.computed &&
    callee.object.type === "Identifier" &&
    callee.object.name === "Number" &&
    (callee.property.name === "parseFloat" || callee.property.name === "parseInt")
  ) {
    return `Number.${callee.property.name}`;
  }

  return null;
}

const noNumberCoercion = {
  meta: {
    type: "problem",
    docs: {
      description:
        "Form input is parsed by shared/numeric-input.ts, so validation and save cannot disagree.",
    },
  },
  create(context) {
    return {
      CallExpression(node) {
        const name = numberCoercionName(node.callee);

        if (name === null) return;
        context.report({
          node,
          message: `Parse form input with parseDecimal, parseWholeNumber or parseCents from @/shared/numeric-input. \`${name}\` turns "" into 0 and "1e2" into 100, or returns NaN, instead of a field error.`,
        });
      },
    };
  },
};

const RAW_CONTROLS = new Map([
  ["button", "<Button> from @/components/ui/button, or buttonVariants on a link"],
  ["input", "<Input>, <Checkbox>, <Switch>, <RadioGroup> or <NumberField> from @/components/ui"],
  ["select", "<Select> from @/components/ui/select"],
  ["textarea", "<Textarea> from @/components/ui/textarea"],
  ["label", "<Label> from @/components/ui/label"],
  ["table", "<Table> from @/components/ui/table"],
  ["thead", "<TableHeader> from @/components/ui/table"],
  ["tbody", "<TableBody> from @/components/ui/table"],
  ["tfoot", "<TableFooter> from @/components/ui/table"],
  ["tr", "<TableRow> from @/components/ui/table"],
  ["th", "<TableHead> from @/components/ui/table"],
  ["td", "<TableCell> from @/components/ui/table"],
  ["caption", "<TableCaption> from @/components/ui/table"],
  ["dialog", "<Dialog> or <AlertDialog> from @/components/ui"],
  ["details", "<Accordion> from @/components/ui/accordion"],
  ["summary", "<AccordionTrigger> from @/components/ui/accordion"],
  ["progress", "<Progress> from @/components/ui/progress"],
  ["meter", "<Meter> from @/components/ui/meter"],
  ["hr", "<Separator> from @/components/ui/separator"],
  ["kbd", "<Kbd> from @/components/ui/kbd"],
]);

const noRawControls = {
  meta: {
    type: "suggestion",
    docs: {
      description:
        "Controls, tables and overlays come from the coss kit in src/components/ui, so they look and behave the same everywhere.",
    },
  },
  create(context) {
    return {
      JSXOpeningElement(node) {
        if (node.name.type !== "JSXIdentifier") return;
        const replacement = RAW_CONTROLS.get(node.name.name);

        if (replacement === undefined) return;
        context.report({
          node,
          message: `Replace the raw <${node.name.name}> with ${replacement}. If src/components/ui lacks the primitive, add it from coss with \`pnpm dlx shadcn@latest add @coss/<name>\` rather than styling the element by hand.`,
        });
      },
    };
  },
};

const FOCUS_UTILITY = /^(?:ring(?:-\d+|-ring|-\[.+\])?|outline(?:-.+)?)$/u;

const BESPOKE_STYLES = [
  {
    matches: (utility) => /^bg-card(?:\/|$)/u.test(utility),
    fix: "Render <Card> or <Frame> from @/components/ui, or <SettingsGroup>, instead of painting a card surface",
  },
  {
    matches: (utility) => utility === "animate-pulse",
    fix: "Render <Skeleton> from @/components/ui/skeleton or <LineSkeleton> instead of a pulsing box",
  },
  {
    matches: (utility) => utility === "underline",
    fix: "Render <TextLink> from @/components/text-link instead of underlining a link by hand",
  },
  {
    matches: (utility, variants) =>
      (variants.includes("focus-visible") || variants.includes("focus")) &&
      FOCUS_UTILITY.test(utility),
    fix: "A hand-drawn focus ring means a hand-built control: render <Button>, buttonVariants, <TextLink> or a primitive from @/components/ui instead",
  },
];

function splitVariants(token) {
  const parts = [];
  let depth = 0;
  let start = 0;

  for (let index = 0; index < token.length; index += 1) {
    const character = token[index];

    if (character === "[" || character === "(") depth += 1;
    else if (character === "]" || character === ")") depth -= 1;
    else if (character === ":" && depth === 0) {
      parts.push(token.slice(start, index));
      start = index + 1;
    }
  }

  parts.push(token.slice(start));
  const utility = parts.pop().replace(/^!/u, "").replace(/!$/u, "");

  return { utility, variants: parts };
}

function collectStrings(node, strings) {
  if (node === null || typeof node !== "object") return;

  if (node.type === "Literal" && typeof node.value === "string") {
    strings.push({ node, text: node.value });

    return;
  }

  if (node.type === "TemplateElement") {
    strings.push({ node, text: node.value.cooked ?? node.value.raw });

    return;
  }

  for (const [key, value] of Object.entries(node)) {
    if (key === "parent" || key === "loc" || key === "range") continue;

    if (Array.isArray(value)) {
      for (const child of value) collectStrings(child, strings);
    } else if (value !== null && typeof value === "object" && typeof value.type === "string") {
      collectStrings(value, strings);
    }
  }
}

const noBespokeStyles = {
  meta: {
    type: "suggestion",
    docs: {
      description:
        "Card surfaces, skeletons, error text, links and focus rings come from shared components, not one-off utility classes.",
    },
  },
  create(context) {
    return {
      JSXAttribute(node) {
        if (node.name.type !== "JSXIdentifier" || node.name.name !== "className") return;

        if (node.value === null) return;
        const strings = [];
        collectStrings(node.value, strings);

        for (const { node: literal, text } of strings) {
          const reported = new Set();

          for (const token of text.split(/\s+/u)) {
            if (token === "") continue;
            const { utility, variants } = splitVariants(token);
            const style = BESPOKE_STYLES.find((candidate) => candidate.matches(utility, variants));

            if (style === undefined || reported.has(style)) continue;
            reported.add(style);
            context.report({
              node: literal,
              message: `\`${token}\` styles UI by hand. ${style.fix}.`,
            });
          }
        }
      },
    };
  },
};

const UI_LIBRARY_PATH = /(?:^|\/)src\/components\/ui\//;
const DESTRUCTIVE_TEXT_CLASS = /(?:^|[\s:])text-destructive(?:-foreground)?(?![\w-])/u;
const ALERT_COMPONENTS = new Set(["Alert", "FieldError"]);

const UI_LIBRARY_FEEDBACK_MESSAGE =
  'Use `Alert` from `@/components/ui/alert` for messages, `FieldError` from `@/components/ui/field` (or `InlineFieldError` outside a `Field`) for field errors, or `<Text variant="error">` for a status shown in red.';

function jsxAttributeName(node) {
  return node.name.type === "JSXIdentifier" ? node.name.name : null;
}

function jsxElementName(openingElement) {
  const { name } = openingElement;

  if (name.type === "JSXIdentifier") return name.name;

  if (name.type === "JSXMemberExpression") return name.property.name;

  return null;
}

function staticStringValue(value) {
  if (value?.type === "Literal") return value.value;

  if (value?.type === "JSXExpressionContainer" && value.expression.type === "Literal") {
    return value.expression.value;
  }

  return null;
}

const uiLibraryFeedback = {
  meta: {
    type: "suggestion",
    docs: {
      description:
        "Error and alert UI comes from the UI library: Alert for messages and FieldError for field errors.",
    },
  },
  create(context) {
    if (UI_LIBRARY_PATH.test(posixPath(context))) return {};

    return {
      JSXAttribute(node) {
        const name = jsxAttributeName(node);

        if (name === "role") {
          if (staticStringValue(node.value) !== "alert") return;

          if (ALERT_COMPONENTS.has(jsxElementName(node.parent))) return;
          context.report({ node, message: UI_LIBRARY_FEEDBACK_MESSAGE });

          return;
        }

        if (name !== "className" || node.value === null) return;

        const strings = [];
        collectStrings(node.value, strings);

        if (!strings.some(({ text }) => DESTRUCTIVE_TEXT_CLASS.test(text))) return;
        context.report({ node, message: UI_LIBRARY_FEEDBACK_MESSAGE });
      },
    };
  },
};

const ICON_TEXT_FIX =
  'Render <IconText icon={…}> from "@/components/icon-text", which centres the icon on the first line of text at any font size or line height';

const VERTICAL_NUDGE = /^-?(?:m[tby]|top|bottom|inset-y|translate-y|align)-/u;

const ALIGNED_CONTROLS = new Set(["Checkbox", "Radio", "Switch"]);

const ICON_NAME = /^(?:[A-Z]\w*)?Icon$/u;

const TEXT_CONTAINERS = new Set(["Label", "FieldLabel"]);

function jsxContainer(element) {
  let current = element.parent;

  while (
    current?.type === "JSXExpressionContainer" ||
    current?.type === "ConditionalExpression" ||
    current?.type === "LogicalExpression"
  ) {
    current = current.parent;
  }

  return current?.type === "JSXElement" ? current : null;
}

function isMeaningfulChild(child) {
  if (child.type === "JSXText") return child.value.trim() !== "";

  if (child.type === "JSXExpressionContainer")
    return child.expression.type !== "JSXEmptyExpression";

  return child.type === "JSXElement" || child.type === "JSXFragment";
}

function containsChild(child, element) {
  return child.range[0] <= element.range[0] && element.range[1] <= child.range[1];
}

function callsVariants(openingElement) {
  const className = openingElement.attributes.find(
    (attribute) => attribute.type === "JSXAttribute" && jsxAttributeName(attribute) === "className",
  );

  if (className?.value?.type !== "JSXExpressionContainer") return false;
  const { expression } = className.value;

  return (
    expression.type === "CallExpression" &&
    expression.callee.type === "Identifier" &&
    expression.callee.name.endsWith("Variants")
  );
}

function verticalNudge(openingElement) {
  const className = openingElement.attributes.find(
    (attribute) => attribute.type === "JSXAttribute" && jsxAttributeName(attribute) === "className",
  );

  if (className?.value === null || className === undefined) return null;
  const strings = [];
  collectStrings(className.value, strings);

  for (const { text } of strings) {
    for (const token of text.split(/\s+/u)) {
      if (token !== "" && VERTICAL_NUDGE.test(splitVariants(token).utility)) return token;
    }
  }

  return null;
}

const iconAlignment = {
  meta: {
    type: "suggestion",
    docs: {
      description:
        "Icons beside text are sized and centred by the UI kit or <IconText>, never by hand, so every icon sits on the centre of its line.",
    },
  },
  create(context) {
    if (UI_LIBRARY_PATH.test(posixPath(context))) return {};
    const icons = new Set();
    const kit = new Set();
    const controls = new Set();

    return {
      ImportDeclaration(node) {
        const source = node.source.value;

        for (const specifier of node.specifiers) {
          const name = specifier.local.name;

          if (source === "lucide-react") icons.add(name);
          else if (source.startsWith("@/components/ui/")) {
            kit.add(name);

            if (ALIGNED_CONTROLS.has(name)) controls.add(name);
          }
        }
      },
      JSXOpeningElement(node) {
        if (node.name.type !== "JSXIdentifier") return;
        const name = node.name.name;
        const isIcon = icons.has(name) || ICON_NAME.test(name);

        if (!isIcon && !controls.has(name)) return;
        const nudge = verticalNudge(node);

        if (nudge !== null) {
          context.report({
            node,
            message: `\`${nudge}\` nudges <${name}> by hand to line it up with text. ${ICON_TEXT_FIX}.`,
          });

          return;
        }

        const size = node.attributes.find(
          (attribute) =>
            attribute.type === "JSXAttribute" && jsxAttributeName(attribute) === "size",
        );

        if (icons.has(name) && size !== undefined) {
          context.report({
            node: size,
            message: `Drop \`size\` from <${name}>: UI kit components and <IconText> size their icons with CSS, which overrides this prop. Use a \`size-*\` class where an icon must differ.`,
          });
        }

        const container = jsxContainer(node.parent);

        if (container === null) return;
        const containerName = jsxElementName(container.openingElement);

        const alignsChildren = kit.has(containerName) && !TEXT_CONTAINERS.has(containerName);

        if (alignsChildren || callsVariants(container.openingElement)) return;

        const besideContent = container.children.some(
          (child) => !containsChild(child, node.parent) && isMeaningfulChild(child),
        );

        if (!besideContent) return;
        context.report({
          node,
          message: `<${name}> sits beside other content in hand-built markup, so its vertical alignment depends on that markup's line height. ${ICON_TEXT_FIX}, or put it in a UI kit component such as <Button> or <Badge>.`,
        });
      },
    };
  },
};

const DEFAULT_PALETTE =
  "(?:slate|gray|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose|mauve|mist|olive|taupe)";

const PALETTE_REFERENCE = new RegExp(
  `--color-${DEFAULT_PALETTE}-\\d+|(?:^|[\\s:!])[\\w-]+-${DEFAULT_PALETTE}-\\d+`,
);

const CONCRETE_COLOR = /#[\da-f]{3,8}\b|\b(?:rgb|rgba|hsl|hsla|oklch|oklab|lab|lch|hwb|color)\(/i;

const COLOR_PROPERTY =
  /^(?:color|background(?:Color|Image)?|border(?:(?:Top|Right|Bottom|Left|Inline|Block)(?:Start|End)?)?(?:Color)?|fill|stroke|boxShadow|textShadow|filter|stopColor|outline(?:Color)?|accentColor|caretColor|textDecorationColor|floodColor|lightingColor)$/;

const NAMED_COLORS = new Set(
  "aliceblue antiquewhite aqua aquamarine azure beige bisque black blanchedalmond blue blueviolet brown burlywood cadetblue chartreuse chocolate coral cornflowerblue cornsilk crimson cyan darkblue darkcyan darkgoldenrod darkgray darkgreen darkgrey darkkhaki darkmagenta darkolivegreen darkorange darkorchid darkred darksalmon darkseagreen darkslateblue darkslategray darkslategrey darkturquoise darkviolet deeppink deepskyblue dimgray dimgrey dodgerblue firebrick floralwhite forestgreen fuchsia gainsboro ghostwhite gold goldenrod gray green greenyellow grey honeydew hotpink indianred indigo ivory khaki lavender lavenderblush lawngreen lemonchiffon lightblue lightcoral lightcyan lightgoldenrodyellow lightgray lightgreen lightgrey lightpink lightsalmon lightseagreen lightskyblue lightslategray lightslategrey lightsteelblue lightyellow lime limegreen linen magenta maroon mediumaquamarine mediumblue mediumorchid mediumpurple mediumseagreen mediumslateblue mediumspringgreen mediumturquoise mediumvioletred midnightblue mintcream mistyrose moccasin navajowhite navy oldlace olive olivedrab orange orangered orchid palegoldenrod palegreen paleturquoise palevioletred papayawhip peachpuff peru pink plum powderblue purple rebeccapurple red rosybrown royalblue saddlebrown salmon sandybrown seagreen seashell sienna silver skyblue slateblue slategray slategrey snow springgreen steelblue tan teal thistle tomato turquoise violet wheat white whitesmoke yellow yellowgreen".split(
    " ",
  ),
);

const designTokenColors = {
  meta: {
    type: "problem",
    docs: {
      description: "UI colours use Huia design tokens; Tailwind's default palette is unavailable.",
    },
  },
  create(context) {
    if (!/(?:^|\/)src\//.test(posixPath(context)) || /\.test\.[jt]sx?$/.test(posixPath(context)))
      return {};

    function check(node, text) {
      if (typeof text !== "string") return;

      const parent = node.type === "TemplateElement" ? node.parent.parent : node.parent;
      const attribute = parent?.type === "JSXAttribute" ? parent : parent?.parent;

      const jsxValue =
        attribute?.type === "JSXAttribute" && COLOR_PROPERTY.test(attribute.name.name);

      const propertyName = parent?.type === "Property" ? (parent.key.name ?? parent.key.value) : "";
      const uiValue = jsxValue || COLOR_PROPERTY.test(propertyName);

      const arbitraryNamedColors = text.matchAll(
        /(?:^|[\s:!])(?:bg|text|border(?:-[a-z]+)?|ring|outline|fill|stroke|shadow|from|via|to|decoration|accent|caret|divide|placeholder)-\[(?:color:)?([a-z]+)\]/gi,
      );

      const arbitraryColor =
        (text.includes("[") && CONCRETE_COLOR.test(text)) ||
        [...arbitraryNamedColors].some((match) => NAMED_COLORS.has(match[1].toLowerCase()));

      if (
        PALETTE_REFERENCE.test(text) ||
        arbitraryColor ||
        (uiValue &&
          (CONCRETE_COLOR.test(text) ||
            text
              .toLowerCase()
              .split(/[\s,()]+/)
              .some((word) => NAMED_COLORS.has(word))))
      ) {
        context.report({
          node,
          message:
            "Use a Huia semantic colour token or the explicit black/white tokens; define fixed output colours in their domain palette.",
        });
      }
    }

    return {
      Literal(node) {
        check(node, node.value);
      },
      TemplateElement(node) {
        check(node, node.value.raw);
      },
    };
  },
};

const BUILT_IN_ERRORS = new Set([
  "Error",
  "AggregateError",
  "EvalError",
  "RangeError",
  "ReferenceError",
  "SuppressedError",
  "SyntaxError",
  "TypeError",
  "URIError",
  "DOMException",
]);

const GLOBAL_OBJECTS = new Set(["globalThis", "window"]);

const TEST_FILE = /\.test\.[jt]sx?$/u;

function convexErrorBindings(program) {
  const names = new Set();
  const namespaces = new Set();

  for (const statement of program.body) {
    if (statement.type !== "ImportDeclaration" || statement.source.value !== "convex/values") {
      continue;
    }

    for (const specifier of statement.specifiers) {
      if (specifier.type === "ImportNamespaceSpecifier") namespaces.add(specifier.local.name);
      else if (
        specifier.type === "ImportSpecifier" &&
        importedSpecifierName(specifier.imported) === "ConvexError"
      ) {
        names.add(specifier.local.name);
      }
    }
  }

  return { names, namespaces };
}

function isLocallyBound(context, identifier) {
  for (let scope = context.sourceCode.getScope(identifier); scope; scope = scope.upper) {
    if ((scope.set.get(identifier.name)?.defs.length ?? 0) > 0) return true;
  }

  return false;
}

const taggedErrorClass = {
  meta: {
    type: "problem",
    docs: {
      description:
        "Error classes extend Data.TaggedError from effect, so every expected failure is a typed value with a stable _tag.",
    },
  },
  create(context) {
    if (TEST_FILE.test(posixPath(context))) return {};
    const convexError = convexErrorBindings(context.sourceCode.ast);

    const errorSuperclass = (superClass) => {
      if (superClass.type === "Identifier") {
        if (convexError.names.has(superClass.name)) return "ConvexError";

        return BUILT_IN_ERRORS.has(superClass.name) && !isLocallyBound(context, superClass)
          ? superClass.name
          : null;
      }

      if (superClass.type !== "MemberExpression" || superClass.object.type !== "Identifier") {
        return null;
      }

      const { object } = superClass;
      const property = memberPropertyName(superClass);

      if (property === "ConvexError" && convexError.namespaces.has(object.name)) {
        return resolvedDefinition(context, object)?.type === "ImportBinding" ? "ConvexError" : null;
      }

      return GLOBAL_OBJECTS.has(object.name) &&
        BUILT_IN_ERRORS.has(property) &&
        !isLocallyBound(context, object)
        ? property
        : null;
    };

    const check = (node) => {
      if (node.superClass === null) return;
      const superName = errorSuperclass(node.superClass);

      if (superName === null) return;
      const name = declaredFunctionName(node) ?? "MyError";
      context.report({
        node: node.superClass,
        message: `Declare this error as \`class ${name} extends Data.TaggedError("${name}")<{ ... }> {}\` with Data from "effect" instead of extending ${superName}, and return it in a Result or an Effect failure. Throw defects with shouldNeverHappen or casesHandled from @/shared/defects.`,
      });
    };

    return {
      ClassDeclaration: check,
      ClassExpression: check,
    };
  },
};

function resolvedDefinition(context, identifier) {
  for (let scope = context.sourceCode.getScope(identifier); scope; scope = scope.upper) {
    const definition = scope.set.get(identifier.name)?.defs[0];

    if (definition !== undefined) return definition;
  }

  return null;
}

function memberPropertyName(node) {
  if (node?.type !== "MemberExpression") return null;

  if (!node.computed) return node.property.name;

  return node.property.type === "Literal" && typeof node.property.value === "string"
    ? node.property.value
    : null;
}

function isGlobalObject(context, node, name) {
  if (node?.type === "Identifier") return node.name === name && !isLocallyBound(context, node);

  return (
    memberPropertyName(node) === name &&
    node.object.type === "Identifier" &&
    node.object.name === "globalThis" &&
    !isLocallyBound(context, node.object)
  );
}

function constInitializer(context, node) {
  if (node?.type !== "Identifier") return null;
  const definition = resolvedDefinition(context, node);

  return definition?.type === "Variable" &&
    definition.parent?.kind === "const" &&
    definition.node.id.type === "Identifier"
    ? definition.node.init
    : null;
}

function importOf(context, identifier) {
  const definition = resolvedDefinition(context, identifier);

  if (definition?.type !== "ImportBinding") return null;
  const specifier = definition.node;
  const declaration = definition.parent ?? specifier.parent;

  return { specifier, source: declaration.source.value };
}

function isGlobalMember(context, node, objectName, propertyName) {
  return (
    memberPropertyName(node) === propertyName && isGlobalObject(context, node.object, objectName)
  );
}

const CLIENT_OR_SHARED_PATH = /(?:^|\/)(?:src|shared)\//u;

const noConvexErrorInClientOrShared = {
  meta: {
    type: "problem",
    docs: {
      description:
        "A ConvexError rejects a Convex request, so only convex/ constructs one; src/ and shared/ return typed failures.",
    },
  },
  create(context) {
    const path = posixPath(context);

    if (!CLIENT_OR_SHARED_PATH.test(path) || TEST_FILE.test(path)) return {};
    const convexError = convexErrorBindings(context.sourceCode.ast);

    const isConvexError = (callee) => {
      if (callee.type === "Identifier") {
        return (
          convexError.names.has(callee.name) &&
          resolvedDefinition(context, callee)?.type === "ImportBinding"
        );
      }

      return (
        memberPropertyName(callee) === "ConvexError" &&
        callee.object.type === "Identifier" &&
        convexError.namespaces.has(callee.object.name) &&
        resolvedDefinition(context, callee.object)?.type === "ImportBinding"
      );
    };

    return {
      NewExpression(node) {
        const alias = constInitializer(context, node.callee);

        if (!isConvexError(node.callee) && (alias === null || !isConvexError(alias))) return;
        context.report({
          node,
          message:
            'Return a tagged failure (`class X extends Data.TaggedError("X")`) in a Result, or a `kind` union, instead of constructing a ConvexError: a ConvexError rejects a Convex request, so only convex/ creates one. Importing ConvexError to classify a caught error with `instanceof` is fine.',
        });
      },
    };
  },
};

const JSON_MODULE_PATH = /(?:^|\/)shared\/json\.ts$/u;

const noRawJsonParse = {
  meta: {
    type: "problem",
    docs: {
      description:
        "JSON is parsed by parseJson in shared/json.ts, which returns a typed failure instead of throwing a SyntaxError.",
    },
  },
  create(context) {
    const path = posixPath(context);

    if (JSON_MODULE_PATH.test(path) || TEST_FILE.test(path)) return {};

    const report = (node) => {
      context.report({
        node,
        message:
          'Parse with parseJson from "@/shared/json" (a relative import of shared/json.ts in scripts/ and deploy/), which returns a Result that fails with JsonParseError instead of throwing a SyntaxError; then validate the JsonValue with a Zod schema.',
      });
    };

    return {
      MemberExpression(node) {
        if (isGlobalMember(context, node, "JSON", "parse")) report(node);
      },
      VariableDeclarator(node) {
        if (node.id.type !== "ObjectPattern" || !isGlobalObject(context, node.init, "JSON")) return;

        const destructuresParse = node.id.properties.some(
          (property) =>
            property.type === "Property" &&
            (property.computed
              ? property.key.type === "Literal" && property.key.value === "parse"
              : property.key.name === "parse"),
        );

        if (destructuresParse) report(node);
      },
    };
  },
};

const EFFECT_LOG_METHODS = new Set([
  "log",
  "logError",
  "logWarning",
  "logInfo",
  "logDebug",
  "logFatal",
  "logTrace",
]);

const effectLogFields = {
  meta: {
    type: "problem",
    docs: {
      description:
        "Fields written in an Effect.log* call satisfy LogFields, because Effect accepts any value there, including a raw error.",
    },
  },
  create(context) {
    if (TEST_FILE.test(posixPath(context))) return {};

    return {
      CallExpression(node) {
        const { callee } = node;

        if (
          callee.type !== "MemberExpression" ||
          callee.object.type !== "Identifier" ||
          callee.object.name !== "Effect" ||
          !EFFECT_LOG_METHODS.has(memberPropertyName(callee))
        ) {
          return;
        }

        for (const argument of node.arguments) {
          if (argument.type !== "ObjectExpression") continue;

          context.report({
            node: argument,
            message:
              "Write these log fields as `{ ... } satisfies LogFields`, with LogFields from @/shared/log-line, so that only named primitives reach the log. For an unknown error, spread `...errorLogFields(cause)` from @/shared/error-log-fields.",
          });
        }
      },
    };
  },
};

const SDK_ADAPTERS = [
  { sdk: "stripe", owners: ["convex/checkouts/stripe.ts"] },
  { sdk: "papaparse", owners: ["src/lib/csv.ts"] },
  { sdk: "fontkit", owners: ["src/features/badges/badge-text-metrics.ts"] },
  {
    sdk: "@react-pdf/renderer",
    owners: ["src/lib/pdf-renderer.ts", "src/features/badges/pdf/", "src/features/door-list/pdf/"],
  },
  { sdk: "zxing-wasm", owners: ["src/features/check-in/", "scripts/bench-qr-decoder.ts"] },
  { sdk: "qrcode", owners: ["src/lib/qr-encoding.ts", "scripts/bench-qr-decoder.ts"] },
  { sdk: "altcha", owners: ["src/features/verification/altcha-widget.tsx"] },
  { sdk: "altcha-lib", owners: ["convex/lib/altcha.ts"] },
];

function staticModuleSource(node) {
  if (node?.type === "Literal" && typeof node.value === "string") return node.value;

  return node?.type === "TemplateLiteral" && node.expressions.length === 0
    ? node.quasis[0].value.cooked
    : null;
}

function isOwnedBy(path, owner) {
  const rooted = `/${path}`;

  return owner.endsWith("/") ? rooted.includes(`/${owner}`) : rooted.endsWith(`/${owner}`);
}

function ownerLabel(owner) {
  return owner.endsWith("/") ? `${owner}**` : owner;
}

const singleSdkAdapter = {
  meta: {
    type: "problem",
    docs: {
      description:
        "Each third-party SDK is imported by one adapter module, which translates its failures into typed values.",
    },
  },
  create(context) {
    const path = posixPath(context);

    if (TEST_FILE.test(path)) return {};

    const check = (node, source) => {
      const adapter = SDK_ADAPTERS.find(
        ({ sdk }) => source === sdk || source.startsWith(`${sdk}/`),
      );

      if (adapter === undefined || adapter.owners.some((owner) => isOwnedBy(path, owner))) return;
      const owners = adapter.owners.map(ownerLabel).join(" or ");
      context.report({
        node,
        message: `Call the adapter in ${owners} instead of importing "${source}" here, so one module owns the ${adapter.sdk} SDK and translates its failures into typed values. A type-only import is fine.`,
      });
    };

    return {
      ImportDeclaration(node) {
        if (isTypeOnlyImport(node) || typeof node.source.value !== "string") return;
        check(node, node.source.value);
      },
      ExportNamedDeclaration(node) {
        if (node.exportKind === "type" || node.source === null) return;

        const typeOnlySpecifiers =
          node.specifiers.length > 0 &&
          node.specifiers.every((specifier) => specifier.exportKind === "type");

        if (typeOnlySpecifiers) return;

        if (typeof node.source.value === "string") check(node, node.source.value);
      },
      ExportAllDeclaration(node) {
        if (node.exportKind === "type") return;

        if (typeof node.source.value === "string") check(node, node.source.value);
      },
      ImportExpression(node) {
        const source = staticModuleSource(node.source);

        if (source !== null) check(node, source);
      },
      TSImportEqualsDeclaration(node) {
        if (
          node.importKind === "type" ||
          node.moduleReference.type !== "TSExternalModuleReference"
        ) {
          return;
        }

        check(node, node.moduleReference.expression.value);
      },
      CallExpression(node) {
        if (!isGlobalObject(context, node.callee, "require")) return;
        const source = staticModuleSource(node.arguments[0]);

        if (source !== null) check(node, source);
      },
    };
  },
};

const PROCESS_MODULES = new Set(["node:process", "process"]);

function isProcessObject(context, node) {
  if (isGlobalObject(context, node, "process")) return true;

  if (node.type !== "Identifier") return false;
  const imported = importOf(context, node);

  if (imported === null || !PROCESS_MODULES.has(imported.source)) return false;
  const { specifier } = imported;

  return (
    specifier.type === "ImportDefaultSpecifier" ||
    specifier.type === "ImportNamespaceSpecifier" ||
    (specifier.type === "ImportSpecifier" &&
      importedSpecifierName(specifier.imported) === "default")
  );
}

function isProcessExit(context, callee) {
  if (callee.type === "MemberExpression") {
    return memberPropertyName(callee) === "exit" && isProcessObject(context, callee.object);
  }

  if (callee.type !== "Identifier") return false;
  const imported = importOf(context, callee);

  return (
    imported !== null &&
    PROCESS_MODULES.has(imported.source) &&
    imported.specifier.type === "ImportSpecifier" &&
    importedSpecifierName(imported.specifier.imported) === "exit"
  );
}

const PROCESS_EXIT_SCOPES = [
  {
    scope: /(?:^|\/)deploy\/cli\//u,
    entrypoints: [/(?:^|\/)deploy\/cli\/main\.ts$/u],
    fix: "Return a tagged failure to deploy/cli/main.ts, which maps it to an exit code",
  },
  {
    scope: /(?:^|\/)scripts\/lib\//u,
    entrypoints: [/(?:^|\/)scripts\/lib\/cli\.ts$/u, /(?:^|\/)scripts\/lib\/processes\.ts$/u],
    fix: "Return a tagged failure to the script's entrypoint, which maps it to an exit code with exitWith from scripts/lib/cli.ts",
  },
];

const noMidStackProcessExit = {
  meta: {
    type: "problem",
    docs: {
      description:
        "Only a CLI entrypoint ends the process; library code returns failures so callers can clean up and tests can run it.",
    },
  },
  create(context) {
    const path = posixPath(context);
    const exitScope = PROCESS_EXIT_SCOPES.find(({ scope }) => scope.test(path));

    if (
      exitScope === undefined ||
      TEST_FILE.test(path) ||
      exitScope.entrypoints.some((entrypoint) => entrypoint.test(path))
    ) {
      return {};
    }

    return {
      CallExpression(node) {
        if (!isProcessExit(context, node.callee)) return;
        context.report({
          node,
          message: `${exitScope.fix}, instead of calling process.exit here: exiting mid-stack skips the caller's cleanup and ends the test run.`,
        });
      },
    };
  },
};

const UNTYPED_THROW_EXEMPT_PATH = [
  /(?:^|\/)convex\/test\//u,
  /(?:^|\/)src\/features\/mcp\/mcp-test-helper\.ts$/u,
  /(?:^|\/)shared\/defects\.ts$/u,
];

const noUntypedErrorThrow = {
  meta: {
    type: "problem",
    docs: {
      description:
        "Expected failures are tagged values and defects go through shouldNeverHappen or casesHandled, so nothing throws a bare Error.",
    },
  },
  create(context) {
    const path = posixPath(context);

    if (TEST_FILE.test(path) || UNTYPED_THROW_EXEMPT_PATH.some((pattern) => pattern.test(path))) {
      return {};
    }

    const isErrorConstruction = (node) =>
      (node?.type === "NewExpression" || node?.type === "CallExpression") &&
      isGlobalObject(context, node.callee, "Error");

    return {
      ThrowStatement(node) {
        const { argument } = node;

        if (
          !isErrorConstruction(argument) &&
          !isErrorConstruction(constInitializer(context, argument))
        ) {
          return;
        }

        context.report({
          node,
          message:
            'Return a tagged failure (`class X extends Data.TaggedError("X")`) in a Result or an Effect failure instead of throwing an untyped Error; for a defect, call shouldNeverHappen or casesHandled from @/shared/defects.',
        });
      },
    };
  },
};

const INDEX_MODULE = /(?:^|\/)index\.(?:d\.)?[cm]?[jt]sx?$/u;
const ROUTES_PATH = /(?:^|\/)src\/routes\//u;

const DEFINING_FILE_FIX =
  "Delete it and import each name from the file that defines it, so a search for the name leads to its code";

function isReExport(statement, importedNames) {
  if (statement.type === "ExportDefaultDeclaration") {
    return (
      statement.declaration.type === "Identifier" && importedNames.has(statement.declaration.name)
    );
  }

  if (statement.type !== "ExportNamedDeclaration" || statement.declaration !== null) return false;

  return (
    statement.specifiers.length > 0 &&
    (statement.source !== null ||
      statement.specifiers.every((specifier) =>
        importedNames.has(importedSpecifierName(specifier.local)),
      ))
  );
}

function isInertStatement(statement) {
  return (
    (statement.type === "ImportDeclaration" && statement.specifiers.length > 0) ||
    (statement.type === "ExpressionStatement" && typeof statement.directive === "string")
  );
}

const noBarrelFile = {
  meta: {
    type: "suggestion",
    docs: {
      description:
        "A name is imported from the file that defines it, so no module only re-exports others, uses `export *`, or is an index outside src/routes/.",
    },
  },
  create(context) {
    const path = posixPath(context);

    return {
      Program(node) {
        if (INDEX_MODULE.test(path) && !ROUTES_PATH.test(path)) {
          context.report({
            node,
            loc: { line: 1, column: 0 },
            message:
              "Rename this index module after what it defines, and import it by that name. Only src/routes/ has index modules, where the router needs them.",
          });
        }

        const importedNames = new Set(
          node.body.flatMap((statement) =>
            statement.type === "ImportDeclaration"
              ? statement.specifiers.map((specifier) => specifier.local.name)
              : [],
          ),
        );

        const code = node.body.filter((statement) => !isInertStatement(statement));

        if (code.length === 0 || !code.every((entry) => isReExport(entry, importedNames))) return;
        context.report({
          node: code[0],
          message: `This file only re-exports other modules. ${DEFINING_FILE_FIX}.`,
        });
      },
      ExportAllDeclaration(node) {
        context.report({
          node,
          message: `\`export *\` hides where each name is defined. ${DEFINING_FILE_FIX}.`,
        });
      },
    };
  },
};

/** Oxlint plugin enforcing Huia architectural purity, UI primitive, and anti-comment conventions. */
export default {
  meta: { name: "huia" },
  rules: {
    "design-token-colors": designTokenColors,
    "shared-module-purity": sharedModulePurity,
    "render-pure": renderPure,
    "single-email-path": singleEmailPath,
    "no-raw-convex-functions": noRawConvexFunctions,
    "require-suppression-reason": requireSuppressionReason,
    "no-comments": noComments,
    "route-max-lines": routeMaxLines,
    "text-and-row-primitives": textAndRowPrimitives,
    "no-number-coercion": noNumberCoercion,
    "no-raw-controls": noRawControls,
    "no-bespoke-styles": noBespokeStyles,
    "ui-library-feedback": uiLibraryFeedback,
    "icon-alignment": iconAlignment,
    "tagged-error-class": taggedErrorClass,
    "no-convex-error-in-client-or-shared": noConvexErrorInClientOrShared,
    "no-raw-json-parse": noRawJsonParse,
    "effect-log-fields": effectLogFields,
    "single-sdk-adapter": singleSdkAdapter,
    "no-mid-stack-process-exit": noMidStackProcessExit,
    "no-untyped-error-throw": noUntypedErrorThrow,
    "no-barrel-file": noBarrelFile,
  },
};
