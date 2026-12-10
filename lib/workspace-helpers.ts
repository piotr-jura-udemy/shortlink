import { nanoid } from "nanoid";

/** Keep createTeam slug behavior locked down. */
export function slugifyTeam(input: string): string {
  // Collapse runs of non-alnum to a single "-" first, so edge trim only needs
  // to strip one leading/trailing hyphen.
  const base = input
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 48);
  return base.length > 0 ? base : "team";
}

export function zodErrorMessage(error: {
  issues: Array<{ message: string }>;
}): string {
  const first = error.issues[0];
  if (!first) {
    throw new Error("Missing validation issue");
  }
  return first.message;
}

export function teamSlugCandidates(baseSlug: string): string[] {
  const slugs = [baseSlug];
  for (let i = 0; i < 7; i += 1) {
    slugs.push(`${baseSlug}-${nanoid(6)}`);
  }
  return slugs;
}
