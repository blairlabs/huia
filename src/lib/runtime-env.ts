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
      const value = source[name];

      return value ? [[name, value]] : [];
    }),
  );
}

export function readPublicEnv(): PublicEnv {
  const runtime = import.meta.env.SSR
    ? pickPublicEnv(process.env)
    : (globalThis.__HUIA_ENV__ ?? {});

  return { ...pickPublicEnv(import.meta.env), ...runtime };
}

export function publicEnvScript(): string {
  const json = JSON.stringify(readPublicEnv()).replaceAll("<", "\\u003c");

  return `globalThis.__HUIA_ENV__=${json}`;
}
