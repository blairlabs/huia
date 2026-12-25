const PUBLIC_ENV_NAMES = [
  "VITE_CONVEX_URL",
  "VITE_APP_URL",
  "VITE_SENTRY_DSN",
  "VITE_SENTRY_RELEASE",
] as const;

type PublicEnvName = (typeof PUBLIC_ENV_NAMES)[number];

type PublicEnv = Partial<Record<PublicEnvName, string>>;

declare global {
  var __HUIA_ENV__: PublicEnv | undefined;
}

function pickPublicEnv(source: Partial<Record<string, string | undefined>>): PublicEnv {
  return Object.fromEntries(
    PUBLIC_ENV_NAMES.flatMap((name) => {
      const value = source[name]?.trim();

      return value ? [[name, value]] : [];
    }),
  );
}

/** Reads allowlisted `VITE_*` variables, trimmed and without the blank ones, letting runtime values (`process.env` on SSR, `globalThis.__HUIA_ENV__` in the browser) override build-time `import.meta.env`. */
export function readPublicEnv(): PublicEnv {
  const runtime = import.meta.env.SSR
    ? pickPublicEnv(process.env)
    : (globalThis.__HUIA_ENV__ ?? {});

  return { ...pickPublicEnv(import.meta.env), ...runtime };
}

/** Serialises the current public runtime environment into an inline script assignment with `<` escaped for safe HTML embedding. */
export function publicEnvScript(): string {
  const json = JSON.stringify(readPublicEnv()).replaceAll("<", String.raw`\u003c`);

  return `globalThis.__HUIA_ENV__=${json}`;
}
