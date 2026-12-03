import { randomUUID } from "node:crypto";
import { ObjectId } from "mongodb";
import { z } from "zod";
import { connect, createSafeDb } from "../src";
import type { SafeConnection, SafeCollection } from "../src";

const schema = z.object({ name: z.string().trim(), views: z.number().default(0),
	createdAt: z.date().default(() => new Date()) }).strict();
let db: SafeConnection;
let users: SafeCollection<typeof schema>;

beforeAll(async () => {
	db = await connect(process.env.MONGODB_URI ?? "mongodb://localhost:27017", {
		databaseName: `mts_simple_${randomUUID()}`, clientOptions: { serverSelectionTimeoutMS: 3000 }
	});
	users = db.collection("users", schema);
});
beforeEach(async () => { await db.raw.collection("users").deleteMany({}); });
afterAll(async () => { try { await db.raw.dropDatabase(); } finally { await db.close(); } });

test("connects, infers a collection and persists defaults and transformations", async () => {
	const input = Object.freeze({ name: "  Marko  " });
	const result = await users.insertOne(input);
	const user = await users.findOne({ _id: result.insertedId });
	expect(user).toMatchObject({ name: "Marko", views: 0, _id: result.insertedId });
	expect(user?.createdAt).toBeInstanceOf(Date);
	expect(input).toEqual({ name: "  Marko  " });
});

test("preserves an explicit implicit-type _id under a strict schema", async () => {
	const _id = new ObjectId();
	await users.insertOne({ _id, name: "Marko" });
	expect((await users.findOne({ _id }))?._id).toEqual(_id);
});

test("parses readonly batches and forwards insertMany driver options", async () => {
	const input = Object.freeze([Object.freeze({ name: " B " }), Object.freeze({ name: " A " })]);
	await users.insertMany(input, { ordered: false });
	const rows = await users.findMany({}, { sort: { name: 1 } });
	expect(rows.map(row => [row.name, row.views])).toEqual([["A", 0], ["B", 0]]);
	expect(input[0]).not.toHaveProperty("_id");
});

test("validates a complete batch before writing even with ordered: false", async () => {
	const invalid = { name: 123 } as unknown as z.input<typeof schema>;
	expect(() => users.insertMany([{ name: "valid" }, invalid], { ordered: false })).toThrow();
	expect(await users.countDocuments()).toBe(0);
});

test("findMany returns arrays and find retains its cursor API", async () => {
	await users.insertMany([{ name: "B" }, { name: "A" }]);
	expect((await users.findMany({}, { sort: { name: 1 }, limit: 1 })).map(row => row.name)).toEqual(["A"]);
	expect(await users.findOne()).not.toBeNull();
	expect(await users.find().toArray()).toHaveLength(2);
});

test("replacements persist normalized input values and defaults", async () => {
	const result = await users.insertOne({ name: "old", views: 10 });
	await users.replaceOne({ _id: result.insertedId }, { name: " replaced " });
	expect(await users.findOne({ _id: result.insertedId })).toMatchObject({ name: "replaced", views: 0 });
	const after = await users.findOneAndReplace({ _id: result.insertedId }, { name: " after " }, { returnDocument: "after" });
	expect(after).toMatchObject({ name: "after", views: 0, _id: result.insertedId });
});

test("supports custom identifiers without collection generics", async () => {
	const custom = db.collection("custom", z.object({ _id: z.string(), name: z.string() }));
	await custom.insertOne({ _id: "custom-id", name: "Marko" });
	expect((await custom.findOne({ _id: "custom-id" }))?.name).toBe("Marko");
});

test("full-document writes accept transform inputs and return output types", async () => {
	const transformed = db.collection("transformed", z.object({ name: z.string().trim(),
		age: z.string().transform(value => Number(value)) }));
	const result = await transformed.insertOne({ name: " Marko ", age: "25" });
	expect(await transformed.findOne({ _id: result.insertedId })).toMatchObject({ name: "Marko", age: 25 });
	await transformed.replaceOne({ _id: result.insertedId }, { name: " Marko ", age: "26" });
	expect((await transformed.findOne({ _id: result.insertedId }))?.age).toBe(26);
});

test("wraps an existing connected Db without taking ownership", async () => {
	const existing = createSafeDb(db.raw);
	await existing.collection("users", schema).insertOne({ name: "Marko" });
	expect(await db.raw.command({ ping: 1 })).toHaveProperty("ok", 1);
	expect(await users.countDocuments()).toBe(1);
});

test("applies database validation defaults and per-collection overrides", async () => {
	const loose = createSafeDb(db.raw, { strict: false }).collection("users", schema);
	await loose.insertOne({ name: " raw ", views: 5, createdAt: new Date() });
	expect((await db.raw.collection("users").findOne({}))?.name).toBe(" raw ");
	const strict = createSafeDb(db.raw, { strict: false }).collection("users", schema, { strict: true });
	const result = await strict.insertOne({ name: " normal " });
	expect((await users.findOne({ _id: result.insertedId }))?.name).toBe("normal");
});

test("by-ID helpers target one document, preserve siblings and report write results", async () => {
	const records = db.collection("helper_users", z.object({
		name: z.string().trim(), profile: z.object({ city: z.string(), bio: z.string().optional() })
	}));
	const a = await records.insertOne({ name: "A", profile: { city: "Bar", bio: "Keep me" } });
	const b = await records.insertOne({ name: "B", profile: { city: "Bar" } });
	const patch = await records.patchById(a.insertedId, { name: " Marko ", "profile.city": "Budva" });
	expect(patch).toMatchObject({ matchedCount: 1, modifiedCount: 1 });
	expect(await records.findById(a.insertedId)).toMatchObject({
		name: "Marko", profile: { city: "Budva", bio: "Keep me" }
	});
	expect((await records.findById(b.insertedId))?.name).toBe("B");
	expect(await records.deleteById(a.insertedId)).toMatchObject({ deletedCount: 1 });
	expect(await records.findById(a.insertedId)).toBeNull();
	expect(await records.findById(b.insertedId)).not.toBeNull();
});

test("patchOne changes one match and object assignment replaces the nested object", async () => {
	const records = db.collection("helper_profiles", z.object({
		name: z.string(), profile: z.object({ city: z.string(), bio: z.string().optional() })
	}));
	await records.insertMany([
		{ name: "A", profile: { city: "Bar", bio: "Old" } },
		{ name: "B", profile: { city: "Bar", bio: "Old" } }
	]);
	expect(await records.patchOne({ "profile.city": "Bar" }, { profile: { city: "Budva" } }))
		.toMatchObject({ matchedCount: 1, modifiedCount: 1 });
	expect((await records.findOne({ "profile.city": "Budva" }))?.profile).toEqual({ city: "Budva" });
	expect(await records.countDocuments({ "profile.bio": "Old" })).toBe(1);
});

test("by-ID helpers report missing matches without creating documents", async () => {
	const id = new ObjectId();
	expect(await users.findById(id)).toBeNull();
	expect(await users.patchById(id, { name: "Missing" })).toMatchObject({ matchedCount: 0, modifiedCount: 0 });
	expect(await users.deleteById(id)).toMatchObject({ deletedCount: 0 });
	expect(await users.countDocuments()).toBe(0);
});

test("by-ID helpers infer custom string identifiers and preserve falsy numeric identifiers", async () => {
	const custom = db.collection("helper_custom", z.object({ _id: z.string(), name: z.string() }));
	await custom.insertOne({ _id: "user-a", name: "A" });
	await custom.patchById("user-a", { name: "B" });
	expect((await custom.findById("user-a"))?.name).toBe("B");
	expect(await custom.deleteById("user-a")).toMatchObject({ deletedCount: 1 });
	const numeric = db.collection("helper_numeric", z.object({ _id: z.number(), name: z.string() }));
	await numeric.insertOne({ _id: 0, name: "Zero" });
	await numeric.patchById(0, { name: "Updated" });
	expect((await numeric.findById(0))?.name).toBe("Updated");
	expect(await numeric.deleteById(0)).toMatchObject({ deletedCount: 1 });
});
