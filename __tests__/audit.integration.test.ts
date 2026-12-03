import { randomUUID } from "node:crypto";
import { MongoClient, ObjectId } from "mongodb";
import { z } from "zod";
import { createSafeCollection } from "../src";

const schema = z.object({
	name: z.string(),
	profile: z.object({ city: z.string() }),
	views: z.number().int().nonnegative()
}).strict();

const client = new MongoClient(process.env.MONGODB_URI ?? "mongodb://localhost:27017", {
	serverSelectionTimeoutMS: 3000
});
const db = client.db(`mts_audit_${randomUUID()}`);
const raw = db.collection("users");
const users = createSafeCollection(db.collection<z.infer<typeof schema>>("users"), schema);
const ids = { valid: new ObjectId(), city: new ObjectId(), views: new ObjectId(), extra: new ObjectId() };

beforeAll(async () => { await client.connect(); });
beforeEach(async () => {
	await raw.deleteMany({});
	// Deliberately use the raw driver to simulate legacy data outside the application schema.
	await raw.insertMany([
		{ _id: ids.valid, name: "Marko", profile: { city: "Bar" }, views: 10 },
		{ _id: ids.city, name: "Ana", profile: { city: 123 }, views: 20 },
		{ _id: ids.views, name: "Luka", profile: { city: "Bar" }, views: "thirty" },
		{ _id: ids.extra, name: "Sara", profile: { city: "Budva" }, views: 5, legacy: true }
	]);
});
afterAll(async () => {
	try { await db.dropDatabase(); } finally { await client.close(); }
});

test("finds malformed stored documents with actionable field paths", async () => {
	const report = await users.audit();
	expect(report).toMatchObject({ scanned: 4, valid: 1, invalid: 3,
		samplesTruncated: false, limitReached: false });
	const badCity = report.samples.find(sample => sample.id instanceof ObjectId && sample.id.equals(ids.city));
	expect(badCity?.issues[0]).toMatchObject({ path: ["profile", "city"], code: "invalid_type" });
	const unknownField = report.samples.find(sample => sample.id instanceof ObjectId && sample.id.equals(ids.extra));
	expect(unknownField?.issues[0].code).toBe("unrecognized_keys");
});

test("does not modify stored documents", async () => {
	const before = await raw.find({}).sort({ _id: 1 }).toArray();
	await users.audit();
	expect(await raw.find({}).sort({ _id: 1 }).toArray()).toEqual(before);
});

test("supports typed nested filters while auditing every matching document", async () => {
	const report = await users.audit({ filter: { "profile.city": "Bar" } });
	expect(report).toMatchObject({ scanned: 2, valid: 1, invalid: 1 });
	expect(report.samples[0].id).toEqual(ids.views);
});

test("bounds the scan and retained error samples", async () => {
	const report = await users.audit({ maxDocuments: 2, sampleLimit: 1, batchSize: 1 });
	expect(report.scanned).toBe(2);
	expect(report.valid + report.invalid).toBe(2);
	expect(report.samples.length).toBeLessThanOrEqual(1);
	expect(report.limitReached).toBe(true);
});

test("reports exact counts without retaining samples", async () => {
	const report = await users.audit({ sampleLimit: 0 });
	expect(report.invalid).toBe(3);
	expect(report.samples).toEqual([]);
	expect(report.samplesTruncated).toBe(true);
});

test("supports asynchronous schema refinements over stored data", async () => {
	const asyncSchema = z.object({
		name: z.string().refine(async name => name !== "Marko", "Reserved name"),
		profile: z.object({ city: z.string() }), views: z.number()
	});
	const audited = createSafeCollection(db.collection<z.infer<typeof asyncSchema>>("users"), asyncSchema);
	const report = await audited.audit({ filter: { views: 10 } });
	expect(report).toMatchObject({ scanned: 1, valid: 0, invalid: 1 });
	expect(report.samples[0].issues[0]).toMatchObject({ path: ["name"], message: "Reserved name" });
});

test("can compare legacy data with a new schema without persisting its defaults", async () => {
	const newSchema = z.object({ name: z.string(), migrated: z.boolean().default(false) });
	const audited = createSafeCollection(db.collection<z.infer<typeof newSchema>>("users"), newSchema);
	expect((await audited.audit()).valid).toBe(4);
	expect(await raw.countDocuments({ migrated: { $exists: true } })).toBe(0);
});

test("is independent of the CRUD strict-mode setting", async () => {
	const audited = createSafeCollection(db.collection<z.infer<typeof schema>>("users"), schema, { strict: false });
	expect((await audited.audit()).invalid).toBe(3);
});

test("does not treat the implicit _id as an unknown property in strict schemas", async () => {
	const report = await users.audit({ filter: { name: "Marko" } });
	expect(report).toMatchObject({ scanned: 1, valid: 1, invalid: 0 });
});
