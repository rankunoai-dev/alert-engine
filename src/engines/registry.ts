import { NotFoundError } from "@/core/errors";
import { serpPollutionEngine } from "./serp-pollution";
import type { AlertEngine } from "./types";

/**
 * All alert engines the app knows about.
 *
 * To add an engine: build it in src/engines/<slug>/index.ts (see
 * docs/ADDING_AN_ENGINE.md) and add it to this list. Nothing else changes.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any -- each engine has its own config type
const ENGINES: AlertEngine<any>[] = [serpPollutionEngine];

const bySlug = new Map<string, AlertEngine<unknown>>();
for (const engine of ENGINES) {
  if (bySlug.has(engine.meta.slug)) throw new Error(`Duplicate engine slug: ${engine.meta.slug}`);
  bySlug.set(engine.meta.slug, engine);
}

export function listEngines(): AlertEngine<unknown>[] {
  return [...bySlug.values()];
}

export function findEngine(slug: string): AlertEngine<unknown> | undefined {
  return bySlug.get(slug);
}

export function getEngine(slug: string): AlertEngine<unknown> {
  const engine = bySlug.get(slug);
  if (!engine) throw new NotFoundError(`Alert engine "${slug}"`);
  return engine;
}

/** The serialisable part of an engine, for API responses and client components. */
export function describeEngine(engine: AlertEngine<unknown>) {
  return {
    ...engine.meta,
    defaultConfig: engine.defaultConfig,
    configFields: engine.configFields,
    configSections: engine.configSections ?? {},
    findingTypes: engine.findingTypes,
    findingColumns: engine.findingColumns,
    readiness: engine.checkReadiness(),
  };
}

export type EngineDescriptor = ReturnType<typeof describeEngine>;
