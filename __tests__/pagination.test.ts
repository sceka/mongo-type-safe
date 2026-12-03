import type { Collection, Document } from "mongodb";
import { ObjectId } from "mongodb";
import { z } from "zod";
import { createSafeCollection } from "../src";
import type { PaginationOptions } from "../src";

const schema = z.object({
	_id: z.number(), name: z.string().trim(), createdAt: z.date(),
	stats: z.object({ score: z.number() }),
	optional: z.string().optional(), nullable: z.number().nullable(),
	profile: z.object({ city: z.string() }).optional(),
	tags: z.array(z.string()), mixed: z.union([z.string(), z.number()])
});
type User = z.infer<typeof schema>;
const rows = [1, 2, 3].map(id => ({ _id: id, name: `User ${id}`, createdAt: new Date("2025-01-01"),
	stats: { score: 10 }, nullable: null, tags: [], mixed: "x" }));

function setup<TSchema extends z.AnyZodObject>(validator: TSchema, documents: Document[], namespace = "test.users") {
	let index = 0;
	const cursor = { next: jest.fn(async (): Promise<Document | null> => documents[index++] ?? null),
		close: jest.fn(async () => {}) };
	const raw = { namespace, find: jest.fn((_query: unknown, _options: unknown) => cursor) };
	const users = createSafeCollection(raw as unknown as Collection<z.infer<TSchema>>, validator);
	return { users, raw, cursor };
}

function tokenPayload(token: string) {
	return JSON.parse(Buffer.from(token, "base64url").toString("utf8")) as {
		v: number; scope: string; values: [string, unknown][];
	};
}
function tokenWith(token: string, change: (payload: ReturnType<typeof tokenPayload>) => unknown): string {
	return Buffer.from(JSON.stringify(change(tokenPayload(token)))).toString("base64url");
}

test("returns an empty terminal page", async () => {
	const { users, cursor, raw } = setup(schema, []);
	expect(await users.paginate()).toEqual({ items: [], hasNextPage: false, nextCursor: null });
	expect(raw.find).toHaveBeenCalledWith({}, { sort: [["_id", 1]], limit: 21, collation: { locale: "simple" } });
	expect(cursor.close).toHaveBeenCalledTimes(1);
});

test("uses one lookahead record and encodes the last returned record", async () => {
	const { users, cursor, raw } = setup(schema, rows);
	const page = await users.paginate({ sort: { "stats.score": -1 }, limit: 2 });
	expect(page.items).toEqual(rows.slice(0, 2));
	expect(page.hasNextPage).toBe(true);
	expect(tokenPayload(page.nextCursor!).values).toEqual([["number", 10], ["number", 2]]);
	expect(cursor.next).toHaveBeenCalledTimes(3);
	expect(cursor.close).toHaveBeenCalledTimes(1);
	expect(raw.find).toHaveBeenCalledWith({}, { sort: [["stats.score", -1], ["_id", -1]],
		limit: 3, collation: { locale: "simple" } });
});

test("does not manufacture another page when exactly limit records exist", async () => {
	const { users, cursor } = setup(schema, rows.slice(0, 2));
	expect(await users.paginate({ limit: 2 })).toEqual({ items: rows.slice(0, 2), hasNextPage: false, nextCursor: null });
	expect(cursor.next).toHaveBeenCalledTimes(3);
});

test("preserves existing predicates and uses lexicographic continuation with mixed directions", async () => {
	const first = setup(schema, rows);
	const filter = { name: { $ne: "excluded" } };
	const sort = { "stats.score": -1 as const, _id: 1 as const };
	const page = await first.users.paginate({ filter, sort, limit: 1 });
	const second = setup(schema, rows.slice(1));
	await second.users.paginate({ filter, sort, after: page.nextCursor!, limit: 10 });
	expect(second.raw.find.mock.calls[0][0]).toEqual({ $and: [filter, { $or: [
		{ "stats.score": { $lt: 10 } }, { "stats.score": 10, _id: { $gt: 1 } }
	] }] });
});

test("supports a compound sort with three continuation branches", async () => {
	const first = setup(schema, rows);
	const sort = { createdAt: -1 as const, "stats.score": 1 as const };
	const page = await first.users.paginate({ sort, limit: 1 });
	const second = setup(schema, []);
	await second.users.paginate({ sort, after: page.nextCursor! });
	expect(second.raw.find.mock.calls[0][0]).toEqual({ $and: [{}, { $or: [
		{ createdAt: { $lt: rows[0].createdAt } },
		{ createdAt: rows[0].createdAt, "stats.score": { $gt: 10 } },
		{ createdAt: rows[0].createdAt, "stats.score": 10, _id: { $gt: 1 } }
	] }] });
});

test("preserves ObjectId and Date values through tokens", async () => {
	const validator = z.object({ _id: z.instanceof(ObjectId), createdAt: z.date() });
	const docs = [{ _id: new ObjectId(), createdAt: new Date("2025-01-01T10:20:30.123Z") },
		{ _id: new ObjectId(), createdAt: new Date("2025-01-01T10:20:31.123Z") }];
	const first = setup(validator, docs);
	const page = await first.users.paginate({ sort: { createdAt: 1 }, limit: 1 });
	const second = setup(validator, []);
	await second.users.paginate({ sort: { createdAt: 1 }, after: page.nextCursor! });
	expect(second.raw.find.mock.calls[0][0]).toEqual({ $and: [{}, { $or: [
		{ createdAt: { $gt: docs[0].createdAt } },
		{ createdAt: docs[0].createdAt, _id: { $gt: docs[0]._id } }
	] }] });
});

test("uses actual stored string keys instead of transformed keys", async () => {
	const first = setup(schema, [{ ...rows[0], name: "  Bar  " }, rows[1]]);
	const page = await first.users.paginate({ sort: { name: 1 }, limit: 1 });
	expect(page.items[0].name).toBe("  Bar  ");
	expect(tokenPayload(page.nextCursor!).values[0]).toEqual(["string", "  Bar  "]);
});

test.each([
	{ limit: 0 }, { limit: 101 }, { limit: 1.5 }, { limit: NaN }, { limit: "2" },
	{ sort: {} }, { sort: [] }, { sort: { name: "asc" } }, { sort: { nope: 1 } },
	{ sort: { optional: 1 } }, { sort: { nullable: 1 } }, { sort: { "profile.city": 1 } },
	{ sort: { tags: 1 } }, { sort: { mixed: 1 } }, { sort: { _id: 1, name: 1 } },
	{ after: "" }, { after: null }, { signal: {} }, null, []
])("rejects invalid options %p before querying", async options => {
	const { users, raw } = setup(schema, []);
	await expect(users.paginate(options as unknown as PaginationOptions<User>)).rejects.toThrow(/^Invalid pagination/);
	expect(raw.find).not.toHaveBeenCalled();
});

test("rejects invalid filter values before querying", async () => {
	const { users, raw } = setup(schema, []);
	const options = { filter: { "stats.score": "ten" } } as unknown as PaginationOptions<User>;
	await expect(users.paginate(options)).rejects.toThrow(/^Invalid filter/);
	expect(raw.find).not.toHaveBeenCalled();
});

test.each(["collection", "filter", "sort"])("rejects a token for another %s", async changed => {
	const first = setup(schema, rows);
	const page = await first.users.paginate({ limit: 1 });
	const second = setup(schema, [], changed === "collection" ? "test.other" : "test.users");
	const options: PaginationOptions<User> = { after: page.nextCursor! };
	if (changed === "filter") options.filter = { name: "Marko" };
	if (changed === "sort") options.sort = { _id: -1 };
	await expect(second.users.paginate(options)).rejects.toThrow(/does not match/);
	expect(second.raw.find).not.toHaveBeenCalled();
});

test.each([
	"not+base64", "a".repeat(16385), Buffer.from("not-json").toString("base64url"),
	Buffer.from("null").toString("base64url")
])("rejects malformed tokens before querying", async after => {
	const { users, raw } = setup(schema, []);
	await expect(users.paginate({ after })).rejects.toThrow(/Invalid pagination cursor/);
	expect(raw.find).not.toHaveBeenCalled();
});

test.each([
	(payload: ReturnType<typeof tokenPayload>) => ({ ...payload, v: 2 }),
	(payload: ReturnType<typeof tokenPayload>) => ({ ...payload, extra: true }),
	(payload: ReturnType<typeof tokenPayload>) => ({ ...payload, values: [["string", "wrong-type"]] }),
	(payload: ReturnType<typeof tokenPayload>) => ({ ...payload, values: [["number", { $gt: 0 }]] })
])("rejects invalid token payloads before querying", async change => {
	const first = setup(schema, rows);
	const page = await first.users.paginate({ limit: 1 });
	const second = setup(schema, []);
	await expect(second.users.paginate({ after: tokenWith(page.nextCursor!, change) })).rejects.toThrow(/Invalid pagination cursor/);
	expect(second.raw.find).not.toHaveBeenCalled();
});

test.each([
	{ ...rows[0], _id: "wrong" }, { ...rows[0], stats: { score: null } },
	{ ...rows[0], stats: { score: Infinity } }, { ...rows[0], stats: {} }
])("rejects invalid stored sort values and closes the cursor", async document => {
	const { users, cursor } = setup(schema, [document]);
	await expect(users.paginate({ sort: { "stats.score": 1 } })).rejects.toThrow(/Invalid pagination value/);
	expect(cursor.close).toHaveBeenCalledTimes(1);
});

test("rejects invalid sort keys in the lookahead document too", async () => {
	const { users, cursor } = setup(schema, [rows[0], { ...rows[1], stats: { score: NaN } }]);
	await expect(users.paginate({ sort: { "stats.score": 1 }, limit: 1 })).rejects.toThrow(/Invalid pagination value/);
	expect(cursor.close).toHaveBeenCalledTimes(1);
});

test("supports async key refinements and filters", async () => {
	const validator = z.object({ _id: z.number(), name: z.string().refine(async value => value !== "bad") });
	const { users } = setup(validator, [{ _id: 1, name: "good" }]);
	expect((await users.paginate({ filter: { name: "good" }, sort: { name: 1 } })).items).toHaveLength(1);
});

test("rejects already aborted operations before opening a cursor", async () => {
	const controller = new AbortController();
	const reason = new Error("cancelled");
	controller.abort(reason);
	const { users, raw } = setup(schema, rows);
	await expect(users.paginate({ signal: controller.signal })).rejects.toBe(reason);
	expect(raw.find).not.toHaveBeenCalled();
});

test("closes on cancellation and forwards the signal", async () => {
	const controller = new AbortController();
	const reason = new Error("cancelled");
	const { users, cursor, raw } = setup(schema, rows);
	cursor.next.mockImplementationOnce(async () => { controller.abort(reason); return rows[0]; });
	await expect(users.paginate({ signal: controller.signal })).rejects.toBe(reason);
	expect(raw.find.mock.calls[0][1]).toMatchObject({ signal: controller.signal });
	expect(cursor.close).toHaveBeenCalledTimes(1);
});

test("preserves read errors if cleanup also fails", async () => {
	const { users, cursor } = setup(schema, rows);
	const failure = new Error("read failed");
	cursor.next.mockRejectedValueOnce(failure);
	cursor.close.mockRejectedValueOnce(new Error("close failed"));
	await expect(users.paginate()).rejects.toBe(failure);
});

test("rejects oversized input tokens before querying", async () => {
	const { users, raw } = setup(schema, []);
	await expect(users.paginate({ after: "a".repeat(16385) })).rejects.toThrow(/16 KiB/);
	expect(raw.find).not.toHaveBeenCalled();
});

test("rejects malformed date boundaries before querying", async () => {
	const first = setup(schema, rows);
	const page = await first.users.paginate({ sort: { createdAt: 1 }, limit: 1 });
	const second = setup(schema, []);
	const after = tokenWith(page.nextCursor!, payload => ({ ...payload,
		values: [["date", "not-a-date"], payload.values[1]] }));
	await expect(second.users.paginate({ sort: { createdAt: 1 }, after })).rejects.toThrow(/invalid date/);
	expect(second.raw.find).not.toHaveBeenCalled();
});

test("closes the cursor if generating a token would exceed the size bound", async () => {
	const { users, cursor } = setup(schema, [{ ...rows[0], name: "x".repeat(20000) }, rows[1]]);
	await expect(users.paginate({ sort: { name: 1 }, limit: 1 })).rejects.toThrow(/16 KiB/);
	expect(cursor.close).toHaveBeenCalledTimes(1);
});

test("surfaces cleanup failures after a successful read", async () => {
	const { users, cursor } = setup(schema, []);
	const failure = new Error("close failed");
	cursor.close.mockRejectedValueOnce(failure);
	await expect(users.paginate()).rejects.toBe(failure);
});
