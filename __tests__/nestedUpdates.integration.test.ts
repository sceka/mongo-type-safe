import { randomUUID } from "node:crypto";
import { MongoClient } from "mongodb";
import { z } from "zod";
import { createSafeCollection } from "../src";
import type { SafeUpdate } from "../src";

const schema = z.object({
	name: z.string(),
	profile: z.object({ address: z.object({ city: z.string().trim(), country: z.string(), postcode: z.string().optional() }),
		bio: z.string().optional() }).optional(),
	stats: z.object({ views: z.number().int().min(10), bonus: z.number().optional() }),
	settings: z.object({ label: z.string(), enabled: z.boolean().default(true) }),
	createdAt: z.date()
});
type User = z.infer<typeof schema>;

const client = new MongoClient(process.env.MONGODB_URI ?? "mongodb://localhost:27017", {
	serverSelectionTimeoutMS: 3000
});
const db = client.db(`mts_updates_${randomUUID()}`);
const users = createSafeCollection(db.collection<User>("users"), schema);

beforeAll(async () => { await client.connect(); });
beforeEach(async () => {
	await users.deleteMany({});
	await users.insertMany([
		{ name: "Marko", profile: { address: { city: "Bar", country: "ME", postcode: "85000" }, bio: "hello" },
			stats: { views: 20 }, settings: { label: "main", enabled: true }, createdAt: new Date("2025-01-01") },
		{ name: "Ana", stats: { views: 30 }, settings: { label: "main", enabled: true }, createdAt: new Date("2025-01-01") }
	]);
});
afterAll(async () => {
	try { await db.dropDatabase(); } finally { await client.close(); }
});

test("sets a nested leaf while preserving sibling fields and applying Zod normalization", async () => {
	await users.updateOne({ name: "Marko" }, { $set: { "profile.address.city": "  Budva  " } });
	expect((await users.findOne({ name: "Marko" }))?.profile?.address)
		.toEqual({ city: "Budva", country: "ME", postcode: "85000" });
});

test("combines independent set, increment and unset paths atomically", async () => {
	const result = await users.updateOne({ name: "Marko" }, {
		$set: { "profile.address.city": "Budva" },
		$inc: { "stats.views": -1 },
		$unset: { "profile.bio": "" }
	});
	expect(result.modifiedCount).toBe(1);
	const user = await users.findOne({ name: "Marko" });
	expect(user?.stats.views).toBe(19);
	expect(user?.profile?.address.city).toBe("Budva");
	expect(user?.profile).not.toHaveProperty("bio");
});

test("increments multiple documents and initializes a missing optional numeric leaf", async () => {
	const result = await users.updateMany({}, { $inc: { "stats.views": 1, "stats.bonus": 2 } });
	expect(result.modifiedCount).toBe(2);
	const rows = await users.find({}).sort({ name: 1 }).toArray();
	expect(rows.map(user => user.stats)).toEqual([{ views: 31, bonus: 2 }, { views: 21, bonus: 2 }]);
});

test("removes an optional nested leaf without removing its siblings", async () => {
	await users.updateOne({ name: "Marko" }, { $unset: { "profile.address.postcode": 1 } });
	expect((await users.findOne({ name: "Marko" }))?.profile?.address).toEqual({ city: "Bar", country: "ME" });
});

test("unsetting an optional nested leaf is a no-op when the parent is absent", async () => {
	const result = await users.updateOne({ name: "Ana" }, { $unset: { "profile.bio": true } });
	expect(result.modifiedCount).toBe(0);
	expect(await users.findOne({ name: "Ana" })).not.toHaveProperty("profile");
});

test("can remove an entire optional object", async () => {
	await users.updateOne({ name: "Marko" }, { $unset: { profile: "" } });
	expect(await users.findOne({ name: "Marko" })).not.toHaveProperty("profile");
});

test("returns the normalized updated document with returnDocument: after", async () => {
	const user = await users.findOneAndUpdate({ name: "Marko" }, {
		$set: { "profile.address.city": "  Kotor  " }, $inc: { "stats.views": 1 }
	}, { returnDocument: "after" });
	expect(user?.profile?.address.city).toBe("Kotor");
	expect(user?.stats.views).toBe(21);
});

test("preserves the driver's default before-update return behavior", async () => {
	const before = await users.findOneAndUpdate({ name: "Marko" }, { $inc: { "stats.views": 1 } });
	expect(before?.stats.views).toBe(20);
	expect((await users.findOne({ name: "Marko" }))?.stats.views).toBe(21);
});

test("uses normalized values and nested paths during an upsert", async () => {
	await users.updateOne({ name: "Luka" }, { $setOnInsert: {
		"profile.address": { city: "  Ulcinj  ", country: "ME" },
		stats: { views: 10 }, settings: { label: "new", enabled: true }, createdAt: new Date("2025-02-01")
	} }, { upsert: true });
	expect((await users.findOne({ name: "Luka" }))?.profile?.address.city).toBe("Ulcinj");
});

test("applies replacement defaults before writing an embedded object", async () => {
	// validateUpdate supports runtime input from JavaScript; TypeScript uses stored output types.
	const update = { $set: { settings: { label: "new" } } } as unknown as SafeUpdate<User>;
	await users.updateOne({ name: "Marko" }, update);
	expect((await users.findOne({ name: "Marko" }))?.settings).toEqual({ label: "new", enabled: true });
});

test("supports existing min/max operators on nested numeric, string and date fields", async () => {
	await users.updateOne({ name: "Marko" }, { $min: { "stats.views": 15, createdAt: new Date("2024-01-01") },
		$max: { "profile.address.city": "Zabljak" } });
	const user = await users.findOne({ name: "Marko" });
	expect(user?.stats.views).toBe(15);
	expect(user?.createdAt).toEqual(new Date("2024-01-01"));
	expect(user?.profile?.address.city).toBe("Zabljak");
});

test("rejects required-field removal before writing", async () => {
	const update = { $unset: { "profile.address.city": "" } } as unknown as SafeUpdate<User>;
	expect(() => users.updateOne({ name: "Marko" }, update)).toThrow(/required/);
	expect((await users.findOne({ name: "Marko" }))?.profile?.address.city).toBe("Bar");
});

test("rejects conflicting paths before writing", async () => {
	expect(() => users.updateOne({ name: "Marko" }, {
		$set: { "stats.views": 10 }, $inc: { "stats.views": 1 }
	})).toThrow(/conflict/);
	expect((await users.findOne({ name: "Marko" }))?.stats.views).toBe(20);
});

test("accepts empty operator documents as MongoDB no-ops", async () => {
	const result = await users.updateOne({ name: "Marko" }, { $set: {}, $inc: {}, $unset: {} });
	expect(result.modifiedCount).toBe(0);
});
