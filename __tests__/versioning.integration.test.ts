import { randomUUID } from "node:crypto";
import { ObjectId } from "mongodb";
import { connect, createSafeCollection, createSafeDb, VersionConflictError, z } from "../src";
import type { SafeCollection, SafeConnection } from "../src";

const schema = z.object({ name: z.string().trim(), version: z.number().int().nonnegative().default(0),
	tags: z.array(z.string().trim()).default([]), views: z.number().default(0) });
let db: SafeConnection;
let users: SafeCollection<typeof schema>;
beforeAll(async () => {
	db = await connect(process.env.MONGODB_URI ?? "mongodb://localhost:27017", {
		databaseName: `mts_versioning_${randomUUID()}`, clientOptions: { serverSelectionTimeoutMS: 3000 }
	});
	users = db.collection("users", schema);
});
beforeEach(async () => { await users.deleteMany({}); });
afterAll(async () => { try { await db.raw.dropDatabase(); } finally { await db.close(); } });

test("a stale editor cannot overwrite an already saved change", async () => {
	const { insertedId } = await users.insertOne({ name: "Original" });
	const first = (await users.findById(insertedId))!;
	const stale = (await users.findById(insertedId))!;
	const guarded = users.versioned("version");
	const saved = await guarded.patchById(first._id, first.version, { name: " First edit " });
	expect(saved).toMatchObject({ version: 1, result: { matchedCount: 1, modifiedCount: 1 } });
	await expect(guarded.patchById(stale._id, stale.version, { name: "Stale edit", views: 99 })).rejects.toBeInstanceOf(VersionConflictError);
	expect(await users.findById(insertedId)).toMatchObject({ name: "First edit", version: 1, views: 0 });
});

test("ten truly concurrent writes with one expected version produce one winner", async () => {
	const { insertedId } = await users.insertOne({ name: "Original" });
	const guarded = users.versioned("version");
	const attempts = await Promise.allSettled(Array.from({ length: 10 }, (_, index) =>
		guarded.patchById(insertedId, 0, { name: `Writer ${index}`, views: index })));
	const winners = attempts.filter(result => result.status === "fulfilled");
	const conflicts = attempts.filter(result => result.status === "rejected");
	expect(winners).toHaveLength(1);
	expect(conflicts).toHaveLength(9);
	for (const result of conflicts) if (result.status === "rejected") expect(result.reason).toBeInstanceOf(VersionConflictError);
	const stored = (await users.findById(insertedId))!;
	expect(stored.version).toBe(1);
	expect(stored.name).toBe(`Writer ${stored.views}`);
});

test("a successful writer can use the returned version for its next atomic update", async () => {
	const { insertedId } = await users.insertOne({ name: "A" });
	const guarded = users.versioned("version");
	const first = await guarded.updateById(insertedId, 0, { $inc: { views: 2 }, $addToSet: { tags: " ts " } });
	const second = await guarded.patchById(insertedId, first.version, { name: " B " });
	expect(second.version).toBe(2);
	expect(await users.findById(insertedId)).toMatchObject({ name: "B", views: 2, tags: ["ts"], version: 2 });
});

test("a stale conditional deletion cannot remove a newer document", async () => {
	const { insertedId } = await users.insertOne({ name: "A" });
	const guarded = users.versioned("version");
	await guarded.patchById(insertedId, 0, { name: "B" });
	await expect(guarded.deleteById(insertedId, 0)).rejects.toBeInstanceOf(VersionConflictError);
	expect(await users.findById(insertedId)).not.toBeNull();
	expect(await guarded.deleteById(insertedId, 1)).toMatchObject({ acknowledged: true, deletedCount: 1 });
	await expect(guarded.patchById(insertedId, 1, { name: "C" })).rejects.toBeInstanceOf(VersionConflictError);
});

test("missing documents are reported as conflicts and never inserted", async () => {
	await expect(users.versioned("version").patchById(new ObjectId(), 0, { name: "A" })).rejects.toBeInstanceOf(VersionConflictError);
	expect(await users.countDocuments()).toBe(0);
});

test("custom string identifiers and revision field names retain their inferred behavior", async () => {
	const schema = z.object({ _id: z.string(), revision: z.number().int().nonnegative().default(0), name: z.string() });
	const custom = db.collection("custom", schema);
	await custom.insertMany([{ _id: "A", name: "Upper" }, { _id: "a", name: "Lower" }]);
	const guarded = custom.versioned("revision");
	await guarded.patchById("A", 0, { name: "Updated" });
	expect(await custom.findById("A")).toMatchObject({ revision: 1, name: "Updated" });
	expect(await custom.findById("a")).toMatchObject({ revision: 0, name: "Lower" });
});

test("versioned writes always validate even if ordinary collection parsing is disabled", async () => {
	const { insertedId } = await users.insertOne({ name: "A" });
	const guarded = createSafeDb(db.raw, { strict: false }).collection("users", schema).versioned("version");
	await expect(guarded.patchById(insertedId, 0, { name: 123 } as never)).rejects.toThrow();
	await expect(guarded.patchById(insertedId, 0, { version: 5 } as never)).rejects.toThrow(/managed automatically/);
	expect(await users.findById(insertedId)).toMatchObject({ name: "A", version: 0 });
	await guarded.patchById(insertedId, 0, { name: " Normalized " });
	expect(await users.findById(insertedId)).toMatchObject({ name: "Normalized", version: 1 });
});

test("version overflow, unsafe options and inherited unacknowledged writes leave data untouched", async () => {
	const { insertedId } = await users.insertOne({ name: "A", version: Number.MAX_SAFE_INTEGER });
	const guarded = users.versioned("version");
	await expect(guarded.patchById(insertedId, Number.MAX_SAFE_INTEGER, { name: "B" })).rejects.toThrow(/safe integer/);
	await expect(guarded.patchById(insertedId, 0, { name: "B" }, { upsert: true } as never)).rejects.toThrow(/upsert/);
	const raw = db.raw.collection<z.output<typeof schema>>("users", { writeConcern: { w: 0 } });
	// Use the low-level wrapper so the collection-level concern is retained.
	await expect(createSafeCollection(raw, schema).versioned("version").deleteById(insertedId, Number.MAX_SAFE_INTEGER))
		.rejects.toThrow(/acknowledged/);
	expect(await users.findById(insertedId)).toMatchObject({ name: "A", version: Number.MAX_SAFE_INTEGER });
});

test("legacy documents missing a version are not silently adopted", async () => {
	const legacy = await db.raw.collection("users").insertOne({ name: "Legacy", tags: [], views: 0 });
	await expect(users.versioned("version").patchById(legacy.insertedId, 0, { name: "Changed" })).rejects.toBeInstanceOf(VersionConflictError);
	expect(await db.raw.collection("users").findOne({ _id: legacy.insertedId })).not.toHaveProperty("version");
});
