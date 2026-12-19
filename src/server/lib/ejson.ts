/**
 * Extended-JSON helpers: Prisma's `aggregateRaw` speaks EJSON both ways, so
 * dates and ids have to be wrapped going in and unwrapped coming out.
 */

export const ejDate = (d: Date) => ({ $date: d.toISOString() });

const OBJECT_ID = /^[0-9a-f]{24}$/i;

/** Distinct well-formed ids as `$oid`s. A malformed id would make Mongo throw
 *  and take a whole list down with it, so it is dropped instead. */
export function ejIds(ids: readonly string[]): { $oid: string }[] {
  return [...new Set(ids)].filter((id) => OBJECT_ID.test(id)).map((id) => ({ $oid: id }));
}

export function fromEj(value: unknown): unknown {
  if (value && typeof value === "object") {
    const v = value as Record<string, unknown>;
    if ("$date" in v) {
      const d = v.$date;
      if (typeof d === "string") return new Date(d);
      if (d && typeof d === "object" && "$numberLong" in (d as object)) {
        return new Date(Number((d as { $numberLong: string }).$numberLong));
      }
    }
    if ("$oid" in v) return v.$oid;
    if ("$numberLong" in v) return Number(v.$numberLong);
    if ("$numberInt" in v) return Number(v.$numberInt);
    if ("$numberDouble" in v) return Number(v.$numberDouble);
  }
  return value;
}

export const ejNumber = (value: unknown): number => Number(fromEj(value) ?? 0);

export function ejDateOrNull(value: unknown): Date | null {
  const d = fromEj(value);
  return d instanceof Date ? d : null;
}
