import { randomUUID } from "node:crypto";
import { MongoClient, ObjectId } from "mongodb";
import { z } from "zod";
import { createSafeCollection } from "../src";
import type { PaginationSort, TypedFilter } from "../src";

const schema = z.object({ _id: z.number(), name: z.string(), group: z.string(),
	stats: z.object({ score: z.number() }), createdAt: z.date() });
type User = z.infer<typeof schema>;
const client = new MongoClient(process.env.MONGODB_URI ?? "mongodb://localhost:27017", {
	serverSelectionTimeoutMS: 3000
});
const db = client.db(`mts_pages_${randomUUID()}`);
const raw = db.collection<User>("users");
const users = createSafeCollection(raw, schema);

beforeAll(async () => { await client.connect(); });
beforeEach(async () => {
	await raw.deleteMany({});
	await raw.insertMany(Array.from({ length: 15 }, (_, index) => ({
		_id: index + 1, name: `name-${String(index % 4).padStart(2, "0")}`,
		group: index % 2 === 0 ? "A" : "B", stats: { score: Math.floor(index / 3) },
		createdAt: new Date(Date.UTC(2025, 0, Math.floor(index / 3) + 1))
	})));
});
afterAll(async () => {
	try { await db.dropDatabase(); } finally { await client.close(); }
});

async function allPages(sort?: PaginationSort<User>, filter: TypedFilter<User> = {}, limit = 2): Promise<User[]> {
	const items: User[] = [];
	let after: string | undefined;
	for (let count = 0; count < 30; count++) {
		const page = await users.paginate({ sort, filter, limit, after });
		expect(page.items.length).toBeLessThanOrEqual(limit);
		expect(page.hasNextPage).toBe(page.nextCursor !== null);
		items.push(...page.items);
		if (page.nextCursor === null) return items;
		after = page.nextCursor;
	}
	throw new Error("Pagination did not terminate");
}

test.each([
	{ "stats.score": 1 as const },
	{ "stats.score": -1 as const },
	{ "stats.score": -1 as const, _id: 1 as const },
	{ name: 1 as const, "stats.score": -1 as const },
	{ createdAt: -1 as const, name: 1 as const }
])("traverses duplicate sort values without duplicates or gaps: %p", async sort => {
	const keys: [string, 1 | -1][] = Object.entries(sort).map(([path, direction]) => [path, direction!]);
	if (!keys.some(([path]) => path === "_id")) keys.push(["_id", keys[keys.length - 1][1]]);
	const expected = await raw.find({}).collation({ locale: "simple" }).sort(keys).toArray();
	const actual = await allPages(sort);
	expect(actual.map(item => item._id)).toEqual(expected.map(item => item._id));
	expect(new Set(actual.map(item => item._id)).size).toBe(15);
});

test("defaults to ascending _id and handles the final exact-sized page", async () => {
	expect((await allPages(undefined, {}, 3)).map(item => item._id)).toEqual(Array.from({ length: 15 }, (_, index) => index + 1));
});

test("retains base predicates on the same field as the continuation", async () => {
	const items = await allPages({ "stats.score": 1 }, { "stats.score": { $eq: 2 }, group: "A" }, 1);
	expect(items.map(item => item._id)).toEqual([7, 9]);
});

test("does not expose documents outside the supplied group filter", async () => {
	const items = await allPages({ name: -1 }, { group: "B" });
	expect(items).toHaveLength(7);
	expect(items.every(item => item.group === "B")).toBe(true);
});

test("continues after an anchor document is deleted", async () => {
	const sort = { "stats.score": 1 as const };
	const expected = await raw.find({}).sort({ "stats.score": 1, _id: 1 }).toArray();
	const first = await users.paginate({ sort, limit: 4 });
	await raw.deleteOne({ _id: first.items[3]._id });
	const next = await users.paginate({ sort, limit: 4, after: first.nextCursor! });
	expect(next.items.map(item => item._id)).toEqual(expected.slice(4, 8).map(item => item._id));
});

test("allows changing the page size without changing the query context", async () => {
	const first = await users.paginate({ limit: 2 });
	const next = await users.paginate({ after: first.nextCursor!, limit: 5 });
	expect([...first.items, ...next.items].map(item => item._id)).toEqual([1, 2, 3, 4, 5, 6, 7]);
});

test("handles inserts before and after an _id anchor without repeating earlier items", async () => {
	const first = await users.paginate({ limit: 3 });
	const template = first.items[0];
	await raw.insertMany([{ ...template, _id: 0 }, { ...template, _id: 99 }]);
	const next = await users.paginate({ limit: 100, after: first.nextCursor! });
	expect(next.items.map(item => item._id)).toEqual([...Array.from({ length: 12 }, (_, index) => index + 4), 99]);
});

test("supports implicit ObjectId keys and dates in custom sorts", async () => {
	const otherSchema = z.object({ createdAt: z.date() });
	const collection = db.collection<z.infer<typeof otherSchema>>("implicit-ids");
	const other = createSafeCollection(collection, otherSchema);
	await collection.insertMany(Array.from({ length: 5 }, () => ({ createdAt: new Date("2025-01-01") })));
	const expected = await collection.find({}).sort({ createdAt: 1, _id: 1 }).toArray();
	const first = await other.paginate({ sort: { createdAt: 1 }, limit: 2 });
	const second = await other.paginate({ sort: { createdAt: 1 }, limit: 10, after: first.nextCursor! });
	expect([...first.items, ...second.items].map(item => item._id.toHexString()))
		.toEqual(expected.map(item => item._id.toHexString()));
	expect(first.items[0]._id).toBeInstanceOf(ObjectId);
});

test("supports string _id schemas", async () => {
	const otherSchema = z.object({ _id: z.string(), name: z.string() });
	const collection = db.collection<z.infer<typeof otherSchema>>("string-ids");
	await collection.insertMany(["c", "a", "b"].map(_id => ({ _id, name: "same" })));
	const other = createSafeCollection(collection, otherSchema);
	const first = await other.paginate({ limit: 1 });
	const next = await other.paginate({ after: first.nextCursor!, limit: 10 });
	expect([...first.items, ...next.items].map(item => item._id)).toEqual(["a", "b", "c"]);
});

test("uses simple collation even when the collection has a different default", async () => {
	await db.createCollection("collated", { collation: { locale: "en", strength: 2 } });
	const otherSchema = z.object({ _id: z.number(), name: z.string() });
	const collection = db.collection<z.infer<typeof otherSchema>>("collated");
	await collection.insertMany([{ _id: 1, name: "a" }, { _id: 2, name: "A" }, { _id: 3, name: "b" }]);
	const other = createSafeCollection(collection, otherSchema);
	const first = await other.paginate({ sort: { name: 1 }, limit: 1 });
	const next = await other.paginate({ sort: { name: 1 }, after: first.nextCursor!, limit: 10 });
	expect([...first.items, ...next.items].map(item => item.name)).toEqual(["A", "a", "b"]);
});
