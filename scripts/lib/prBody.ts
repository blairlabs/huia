export const PR_TEMPLATE_PATH = ".github/pull_request_template.md";

const HTML_COMMENT = /<!--[\s\S]*?-->/gu;
const SECTION_HEADING = /^## (.+)$/u;

type Section = { heading: string; content: string };

const DEPENDENCY_BUMP_AUTHORS = new Set(["app/dependabot", "dependabot[bot]"]);

export function isDependencyBumpAuthor(login: string): boolean {
  return DEPENDENCY_BUMP_AUTHORS.has(login.toLowerCase());
}

function sections(markdown: string): Section[] {
  const found: Section[] = [];

  for (const line of markdown.replaceAll(HTML_COMMENT, "").split(/\r?\n/u)) {
    const heading = SECTION_HEADING.exec(line)?.[1]?.trim();
    const current = found.at(-1);

    if (heading !== undefined) found.push({ heading, content: "" });
    else if (current) current.content += `${line}\n`;
  }

  return found;
}

export function prBodyProblems(template: string, body: string): string[] {
  const required = sections(template).map((section) => section.heading);
  const written = sections(body);
  const writtenHeadings = written.map((section) => section.heading);
  const problems: string[] = [];

  for (const heading of required) {
    const section = written.find((candidate) => candidate.heading === heading);

    if (!section) problems.push(`Missing the "## ${heading}" section.`);
    else if (section.content.trim() === "") problems.push(`The "## ${heading}" section is empty.`);
  }

  const order = writtenHeadings.filter((heading) => required.includes(heading));

  if (problems.length === 0 && order.join("\n") !== required.join("\n")) {
    problems.push(
      `Put the sections in this order: ${required.map((h) => `"## ${h}"`).join(", ")}.`,
    );
  }

  return problems;
}
