/** Joins an edit made offline with what changed on the server meanwhile, field by field. */
/* eslint-disable @typescript-eslint/no-explicit-any */
const plain = (v: unknown): string => {
  if (Array.isArray(v))
    return JSON.stringify(v.map((x) => (x && typeof x === "object" && "key" in x ? x.key : x)));
  return v === undefined || v === null || v === "" ? "" : JSON.stringify(v);
};
/** A signed picture address differs each time it is fetched; only a new picture is a change. */
const isLink = (v: unknown) => typeof v === "string" && /^https?:/.test(v);

/** Follow from other fields, so they can't clash themselves. */
const DERIVED = ["supplyCount", "stockUnit", "perDose", "daysLeft", "runOutDate", "stockStatus"];

/**
 * @param base what the person saw, @param mine what they saved, @param now what the server has.
 * @returns the body to send, and the fields both sides changed (the server's value is kept for those).
 */
export function compare(base: any, mine: any, now: any) {
  const body: any = {};
  const clashes: { key: string; mine: unknown; theirs: unknown }[] = [];
  for (const key of Object.keys(mine)) {
    const [b, m, n] = [base[key], mine[key], now[key]];
    const changedHere = plain(m) !== plain(b) && !isLink(m);
    const changedThere = plain(n) !== plain(b) && !isLink(n);
    if (key === "stockQuantity" && changedHere && changedThere) {
      // A count is corrected by a difference, so doses and refills from other phones stay counted.
      body[key] = Math.max(0, Math.round((n + (m - b)) * 1000) / 1000);
    } else if (DERIVED.includes(key) || !changedHere) body[key] = key in now ? n : m;
    else {
      body[key] = m;
      if (changedThere && plain(m) !== plain(n)) {
        body[key] = n;
        clashes.push({ key, mine: m, theirs: n });
      }
    }
  }
  return { body, clashes };
}
