import { MongoClient } from "mongodb";
import { z } from "zod";
import { createSafeCollection } from "../src";

const schema = z.object({
	name: z.string(),
	profile: z.object({ address: z.object({ city: z.string(), country: z.string() }) }).optional(),
	stats: z.object({ views: z.number() })
});

const client = new MongoClient(process.env.MONGODB_URI ?? "mongodb://localhost:27017", {
	serverSelectionTimeoutMS: 3000
});
const db = client.db(`mongo_type_safe_nested_${process.pid}`);
const users = createSafeCollection(db.collection<z.infer<typeof schema>>("users"), schema);

beforeAll(async () => { await client.connect(); });

beforeEach(async () => {
	await users.deleteMany({});
	await users.insertMany([
		{ name: "Marko", profile: { address: { city: "Bar", country: "ME" } }, stats: { views: 10 } },
		{ name: "Ana", profile: { address: { city: "Podgorica", country: "ME" } }, stats: { views: 25 } },
		{ name: "Luka", stats: { views: 5 } }
	]);
});

afterAll(async () => {
	try { await db.dropDatabase(); } finally { await client.close(); }
});

test("find matches dotted field equality and comparisons", async () => {
	const matches = await users.find({ "profile.address.city": "Bar", "stats.views": { $gte: 10 } }).toArray();
	expect(matches.map(user => user.name)).toEqual(["Marko"]);
});

test("logical operators and field-level negation match MongoDB semantics", async () => {
	const matches = await users.find({ $and: [
		{ $or: [{ "profile.address.city": "Bar" }, { "stats.views": { $gte: 20 } }] },
		{ "stats.views": { $not: { $lt: 20 } } }
	] }).toArray();
	expect(matches.map(user => user.name)).toEqual(["Ana"]);
	expect(await users.countDocuments({ $nor: [{ "profile.address.city": "Bar" }] })).toBe(2);
});

test("optional ancestors work with $exists", async () => {
	const match = await users.findOne({ "profile.address.city": { $exists: false } });
	expect(match?.name).toBe("Luka");
});

test("updates and deletes select documents using dotted filters", async () => {
	const updated = await users.updateOne({ "profile.address.city": { $regex: /^Bar$/ } }, {
		$set: { stats: { views: 12 } }
	});
	expect(updated.modifiedCount).toBe(1);
	expect((await users.findOne({ "stats.views": 12 }))?.name).toBe("Marko");
	const deleted = await users.deleteMany({ "stats.views": { $lt: 10 } });
	expect(deleted.deletedCount).toBe(1);
});

test("replacement operations and distinct use the same typed filters", async () => {
	const result = await users.replaceOne({ "profile.address.city": "Bar" }, {
		name: "Marko", profile: { address: { city: "Budva", country: "ME" } }, stats: { views: 15 }
	});
	expect(result.modifiedCount).toBe(1);
	expect(await users.distinct("name", { "profile.address.city": "Budva" })).toEqual(["Marko"]);
});

test("embedded document equality remains distinct from a dotted field query", async () => {
	expect(await users.countDocuments({ "profile.address": { city: "Bar", country: "ME" } })).toBe(1);
	expect(await users.countDocuments({ "profile.address.city": "Bar" })).toBe(1);
});
