/**
 * Detect SQLite unique-constraint failures from `@libsql/client` / better-sqlite
 * error shapes without swallowing unrelated errors.
 *
 * Drizzle wraps driver errors in `Failed query: …` with the original as `.cause`,
 * so we walk a short cause chain.
 */
export function isSqliteUniqueConstraintError(error: unknown): boolean {
  let current: unknown = error;
  for (let depth = 0; depth < 4; depth += 1) {
    if (current == null || typeof current !== "object") {
      return false;
    }
    if (errorLooksLikeUniqueConstraint(current)) {
      return true;
    }
    current = (current as { cause?: unknown }).cause;
  }
  return false;
}

function errorLooksLikeUniqueConstraint(error: object): boolean {
  const e = error as {
    code?: unknown;
    message?: unknown;
    rawCode?: unknown;
    extendedCode?: unknown;
  };

  if (
    e.code === "SQLITE_CONSTRAINT_UNIQUE" ||
    e.extendedCode === "SQLITE_CONSTRAINT_UNIQUE"
  ) {
    return true;
  }

  if (e.rawCode === 2067) {
    return true;
  }

  if (
    typeof e.message === "string" &&
    /UNIQUE constraint failed/i.test(e.message)
  ) {
    return true;
  }

  // Shorter "unique" hint only when SQLite reported a generic CONSTRAINT code.
  if (
    e.code === "SQLITE_CONSTRAINT" &&
    typeof e.message === "string" &&
    /unique/i.test(e.message)
  ) {
    return true;
  }

  return false;
}
