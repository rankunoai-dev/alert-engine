import { getSettings } from "@/core/config/env";

/**
 * Small structured logger. Each line is one JSON object carrying the scope and
 * any bound context (traceId, monitorId, runId), so a run's trajectory can be
 * reconstructed from logs. This is the only module allowed to use console.
 */
type Level = "debug" | "info" | "warn" | "error";
type Fields = Record<string, unknown>;

const ORDER: Record<Level, number> = { debug: 10, info: 20, warn: 30, error: 40 };

export interface Logger {
  debug(msg: string, fields?: Fields): void;
  info(msg: string, fields?: Fields): void;
  warn(msg: string, fields?: Fields): void;
  error(msg: string, fields?: Fields): void;
  child(bindings: Fields): Logger;
}

function minLevel(): Level {
  try {
    return getSettings().LOG_LEVEL;
  } catch {
    return "info";
  }
}

function serialize(value: unknown): unknown {
  if (value instanceof Error) return { name: value.name, message: value.message };
  return value;
}

export function createLogger(scope: string, bindings: Fields = {}): Logger {
  const write = (level: Level, msg: string, fields: Fields = {}) => {
    if (ORDER[level] < ORDER[minLevel()]) return;
    const entry: Fields = { time: new Date().toISOString(), level, scope, msg, ...bindings };
    for (const [k, v] of Object.entries(fields)) entry[k] = serialize(v);
    const line = JSON.stringify(entry);
    if (level === "error") console.error(line);
    else if (level === "warn") console.warn(line);
    else console.log(line);
  };
  return {
    debug: (m, f) => write("debug", m, f),
    info: (m, f) => write("info", m, f),
    warn: (m, f) => write("warn", m, f),
    error: (m, f) => write("error", m, f),
    child: (more) => createLogger(scope, { ...bindings, ...more }),
  };
}
