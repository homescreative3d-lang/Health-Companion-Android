/** Tells whether two answers to the same question say the same thing. */

/** Different in every answer, or not shown: signed links, and when a row was saved. */
const PASSING = ["generatedAt", "updatedAt", "url", "profileImageUrl", "doctorPhotoUrl", "userId", "createdByUserId"];

/* eslint-disable @typescript-eslint/no-explicit-any */
function plain(x: any): any {
  if (x === null || x === undefined) return null;
  if (Array.isArray(x)) return x.map((y) => JSON.stringify(plain(y))).sort();
  if (typeof x === "object")
    return Object.fromEntries(
      Object.keys(x)
        .filter((k) => !PASSING.includes(k))
        .sort()
        .map((k) => [k, k === "history" ? plain((x[k] || []).map(({ id, ...h }: any) => (void id, h))) : plain(x[k])])
        .filter(([, v]) => v !== null),
    );
  // A dose turns from planned to missed by the clock alone.
  if (x === "missed") return "pending";
  return typeof x === "string" && /^\d{4}-\d\d-\d\dT/.test(x) ? Date.parse(x) : x;
}
/** The same text for answers that say the same. */
export const gist = (x: unknown) => JSON.stringify(plain(x));
