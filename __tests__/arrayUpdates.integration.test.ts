import { randomUUID } from "node:crypto";
import { connect, z } from "../src";
import type { SafeConnection, SafeCollection } from "../src";

const schema = z.object({
	name: z.string(), tags: z.array(z.string().trim().min(1)).max(4),
	items: z.array(z.object({ sku: z.string().trim(), quantity: z.number().int().positive(), enabled: z.boolean().default(true) })),
	settings: z.object({ favorites: z.array(z.number()).optional() }),
	matrix: z.array(z.array(z.number()))
});
let db: SafeConnection;
let records: SafeCollection<typeof schema>;

beforeAll(async () => {
	db = await connect(process.env.MONGODB_URI ?? "mongodb://localhost:27017", {
		databaseName: `mts_arrays_${randomUUID()}`, clientOptions: { serverSelectionTimeoutMS: 3000 }
	});
	records = db.collection("records", schema);
});
beforeEach(async () => {
	await records.deleteMany({});
	await records.insertMany([
		{ name: "A", tags: ["ts", "ts", "legacy"], items: [], settings: {}, matrix: [] },
		{ name: "B", tags: ["mongo"], items: [], settings: {}, matrix: [] }
	]);
});
afterAll(async () => { try { await db.raw.dropDatabase(); } finally { await db.close(); } });

test("push appends a normalized item and preserves existing duplicates", async () => {
	expect(await records.updateOne({ name: "A" }, { $push: { tags: " mongo " } })).toMatchObject({ modifiedCount: 1 });
	expect((await records.findOne({ name: "A" }))?.tags).toEqual(["ts", "ts", "legacy", "mongo"]);
});

test("each appends multiple values in their supplied order", async () => {
	await records.updateOne({ name: "B" }, { $push: { tags: { $each: [" ts ", "zod"] } } });
	expect((await records.findOne({ name: "B" }))?.tags).toEqual(["mongo", "ts", "zod"]);
});

test("addToSet prevents new duplicates without removing old ones", async () => {
	await records.updateOne({ name: "A" }, { $addToSet: { tags: { $each: [" ts ", "mongo", "mongo"] } } });
	const tags = (await records.findOne({ name: "A" }))!.tags;
	expect(tags.filter(tag => tag === "ts")).toHaveLength(2);
	expect(tags.filter(tag => tag === "mongo")).toHaveLength(1);
});

test("pullAll removes every occurrence of exact normalized values", async () => {
	await records.updateOne({ name: "A" }, { $pullAll: { tags: [" ts ", "missing"] } });
	expect((await records.findOne({ name: "A" }))?.tags).toEqual(["legacy"]);
});

test("array additions initialize a missing optional nested array", async () => {
	await records.updateOne({ name: "A" }, { $push: { "settings.favorites": { $each: [1, 2] } } });
	await records.updateOne({ name: "B" }, { $addToSet: { "settings.favorites": 3 } });
	expect((await records.findOne({ name: "A" }))?.settings.favorites).toEqual([1, 2]);
	expect((await records.findOne({ name: "B" }))?.settings.favorites).toEqual([3]);
});

test("object items are parsed before equality-based additions and removals", async () => {
	const item = { sku: " a ", quantity: 2, enabled: true };
	await records.updateOne({ name: "A" }, { $push: { items: item } });
	await records.updateOne({ name: "A" }, { $addToSet: { items: item } });
	expect((await records.findOne({ name: "A" }))?.items).toEqual([{ sku: "a", quantity: 2, enabled: true }]);
	await records.updateOne({ name: "A" }, { $pullAll: { items: [item] } });
	expect((await records.findOne({ name: "A" }))?.items).toEqual([]);
	expect(item.sku).toBe(" a ");
});

test("an array-valued item differs from each when appending to nested arrays", async () => {
	await records.updateOne({ name: "A" }, { $push: { matrix: [1, 2] } });
	await records.updateOne({ name: "A" }, { $push: { matrix: { $each: [[3], [4, 5]] } } });
	expect((await records.findOne({ name: "A" }))?.matrix).toEqual([[1, 2], [3], [4, 5]]);
});

test("updateMany and findOneAndUpdate share array validation and parsing", async () => {
	expect(await records.updateMany({}, { $addToSet: { tags: " common " } })).toMatchObject({ modifiedCount: 2 });
	const after = await records.findOneAndUpdate({ name: "A" }, { $pullAll: { tags: ["ts"] } }, { returnDocument: "after" });
	expect(after?.tags).toEqual(["legacy", "common"]);
	expect((await records.findOne({ name: "B" }))?.tags).toEqual(["mongo", "common"]);
});

test("invalid elements and overlapping operations leave the stored array unchanged", async () => {
	expect(() => records.updateOne({ name: "A" }, { $push: { tags: { $each: ["valid", 5] } } } as never)).toThrow();
	expect(() => records.updateOne({ name: "A" }, { $push: { tags: "x" }, $pullAll: { tags: ["ts"] } })).toThrow(/conflict/);
	expect((await records.findOne({ name: "A" }))?.tags).toEqual(["ts", "ts", "legacy"]);
});

test("empty modifier lists and empty operator documents are no-ops", async () => {
	expect(await records.updateOne({ name: "A" }, { $push: { tags: { $each: [] } } })).toMatchObject({ modifiedCount: 0 });
	expect(await records.updateOne({ name: "A" }, { $pullAll: { tags: [] } })).toMatchObject({ modifiedCount: 0 });
	expect(await records.updateOne({ name: "A" }, { $addToSet: {} })).toMatchObject({ modifiedCount: 0 });
});

test("array-level bounds are not enforced on an element update; audit can detect the result", async () => {
	await records.updateOne({ name: "A" }, { $push: { tags: { $each: ["x", "y"] } } });
	expect((await records.findOne({ name: "A" }))?.tags).toHaveLength(5);
	expect(await records.audit()).toMatchObject({ scanned: 2, valid: 1, invalid: 1 });
});
