import { existsSync } from "node:fs";
import { resolve as resolvePath } from "node:path";
import { pathToFileURL } from "node:url";

const projectRoot = process.cwd();

export async function resolve(specifier, context, nextResolve) {
  if (specifier === "@/lib/errors") {
    return {
      url: pathToFileURL(resolvePath(projectRoot, "tests/stubs/errors.mjs"))
        .href,
      shortCircuit: true,
    };
  }

  if (specifier.startsWith("@/")) {
    const base = resolvePath(projectRoot, specifier.slice(2));
    const candidates = [
      base,
      `${base}.ts`,
      `${base}.tsx`,
      `${base}.js`,
      resolvePath(base, "index.ts"),
    ];

    for (const candidate of candidates) {
      if (existsSync(candidate)) {
        return {
          url: pathToFileURL(candidate).href,
          shortCircuit: true,
        };
      }
    }
  }

  return nextResolve(specifier, context);
}
