import { AuthorizationError } from "./errors";

// Server actions receive whatever the client posts, so an id typed `string`
// can arrive as an object that Prisma reads as a filter. The scope helpers
// check the id with findFirst and the caller then reuses it in findMany or
// deleteMany, so a filter would pass on one row and act on many. Every scope
// helper therefore accepts only plain string ids.
export function isIdString(id: unknown): id is string {
  return typeof id === "string" && id.length > 0;
}

// Most ids are Postgres uuid columns, where any other string makes the query
// throw ("invalid input syntax for type uuid") instead of finding nothing. A
// read that should show "not found" for a malformed id (a hand-edited URL)
// checks it here first. isIdString stays shape-only because some ids are not
// uuids (report configs and schedules use cuid, plugins use a string key).
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isUuidString(id: unknown): id is string {
  return isIdString(id) && UUID.test(id);
}

export function assertIdString(id: unknown): asserts id is string {
  if (!isIdString(id)) throw new AuthorizationError();
}

export function assertIdStrings(ids: unknown): asserts ids is string[] {
  if (!Array.isArray(ids)) throw new AuthorizationError();
  ids.forEach(assertIdString);
}
