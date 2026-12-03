import type { Collection, Document } from "mongodb";
import { z } from "zod";
import { createSafeCollection } from "../src";
import type { AuditOptions } from "../src";

const schema = z.object({
	name: z.string(),
	profile: z.object({ city: z.string() }),
	views: z.number()
}).strict();
type User = z.infer<typeof schema>;

function setup<TSchema extends z.AnyZodObject>(
	validator: TSchema,
	documents: Document[],
	strict = true
) {
	let index = 0;
	const cursor = {
		next: jest.fn(async (): Promise<Document | null> => documents[index++] ?? null),
		close: jest.fn(async () => {}),
		toArray: jest.fn()
	};
	const raw = { find: jest.fn((_filter: unknown, _options: unknown) => cursor) };
	const users = createSafeCollection(raw as unknown as Collection<z.infer<TSchema>>, validator, { strict });
	return { users, raw, cursor };
}

const valid = { _id: "valid", name: "Marko", profile: { city: "Bar" }, views: 10 };
const invalid = { _id: "invalid", name: "Ana", profile: { city: 123 }, views: "ten" };

test("reports counts, raw identifiers and field issues without retaining documents", async () => {
	const { users, raw, cursor } = setup(schema, [valid, invalid]);
	const report = await users.audit();
	expect(report).toMatchObject({ scanned: 2, valid: 1, invalid: 1,
		samplesTruncated: false, limitReached: false });
	expect(report.samples).toHaveLength(1);
	expect(report.samples[0].id).toBe("invalid");
	expect(report.samples[0].issues.map(issue => issue.path)).toEqual([["profile", "city"], ["views"]]);
	expect(Object.keys(report.samples[0])).toEqual(["id", "issues", "issuesTruncated"]);
	expect(Object.keys(report.samples[0].issues[0]).sort()).toEqual(["code", "message", "path"]);
	expect(raw.find).toHaveBeenCalledWith({}, { batchSize: 100 });
	expect(cursor.toArray).not.toHaveBeenCalled();
	expect(cursor.close).toHaveBeenCalledTimes(1);
});

test("returns an empty report for an empty collection", async () => {
	const { users, cursor } = setup(schema, []);
	expect(await users.audit()).toEqual({ scanned: 0, valid: 0, invalid: 0,
		samples: [], samplesTruncated: false, limitReached: false });
	expect(cursor.close).toHaveBeenCalledTimes(1);
});

test("ignores implicit MongoDB _id when validating a strict application schema", async () => {
	const { users } = setup(schema, [valid]);
	expect((await users.audit()).valid).toBe(1);
});

test("validates _id when declared and does not pretend invalid identifiers are typed", async () => {
	const withId = z.object({ _id: z.number(), name: z.string() }).strict();
	const { users } = setup(withId, [{ _id: "not-a-number", name: "Marko" }]);
	const report = await users.audit();
	expect(report.invalid).toBe(1);
	expect(report.samples[0].id).toBe("not-a-number");
	expect(report.samples[0].issues[0].path).toEqual(["_id"]);
});

test("caps stored samples while continuing to count every invalid document", async () => {
	const { users, cursor } = setup(schema, Array.from({ length: 50 }, (_, id) => ({ ...invalid, _id: id })));
	const report = await users.audit({ sampleLimit: 2 });
	expect(report.scanned).toBe(50);
	expect(report.invalid).toBe(50);
	expect(report.samples.map(sample => sample.id)).toEqual([0, 1]);
	expect(report.samplesTruncated).toBe(true);
	expect(cursor.next).toHaveBeenCalledTimes(51);
});

test("supports counts-only auditing with sampleLimit: 0", async () => {
	const { users } = setup(schema, [valid, invalid]);
	const report = await users.audit({ sampleLimit: 0 });
	expect(report.invalid).toBe(1);
	expect(report.samples).toEqual([]);
	expect(report.samplesTruncated).toBe(true);
});

test("caps the number of issues retained per sample", async () => {
	const { users } = setup(schema, [invalid]);
	const report = await users.audit({ issuesPerSample: 1 });
	expect(report.samples[0].issues).toHaveLength(1);
	expect(report.samples[0].issuesTruncated).toBe(true);
});

test("stops at maxDocuments without reading an additional document", async () => {
	const { users, raw, cursor } = setup(schema, [valid, invalid, valid]);
	const report = await users.audit({ maxDocuments: 2, batchSize: 5 });
	expect(report).toMatchObject({ scanned: 2, valid: 1, invalid: 1, limitReached: true });
	expect(cursor.next).toHaveBeenCalledTimes(2);
	expect(cursor.close).toHaveBeenCalledTimes(1);
	expect(raw.find).toHaveBeenCalledWith({}, { batchSize: 5, limit: 2 });
});

test("does not claim the limit was reached when the cursor ends earlier", async () => {
	const { users } = setup(schema, [valid]);
	expect((await users.audit({ maxDocuments: 2 })).limitReached).toBe(false);
});

test("forwards typed filters unchanged", async () => {
	const { users, raw } = setup(schema, []);
	const filter = { "profile.city": "Bar" };
	await users.audit({ filter });
	expect(raw.find.mock.calls[0][0]).toBe(filter);
});

test("rejects invalid filters before opening a cursor", async () => {
	const { users, raw } = setup(schema, []);
	const options = { filter: { "profile.city": 123 } } as unknown as AuditOptions<User>;
	await expect(users.audit(options)).rejects.toThrow(/^Invalid filter:/);
	expect(raw.find).not.toHaveBeenCalled();
});

test.each([
	{ maxDocuments: 0 }, { maxDocuments: -1 }, { maxDocuments: 1.5 }, { maxDocuments: 2147483648 },
	{ sampleLimit: -1 }, { sampleLimit: 1001 }, { sampleLimit: NaN }, { sampleLimit: "2" },
	{ issuesPerSample: 0 }, { issuesPerSample: 101 }, { issuesPerSample: null },
	{ batchSize: 0 }, { batchSize: 10001 }, { batchSize: Infinity },
	{ signal: null }, { signal: {} },
	null, [], "invalid"
])("rejects invalid audit options %p before querying", async options => {
	const { users, raw } = setup(schema, []);
	await expect(users.audit(options as unknown as AuditOptions<User>)).rejects.toThrow(/^Invalid audit/);
	expect(raw.find).not.toHaveBeenCalled();
});

test("supports asynchronous Zod refinements and validates sequentially", async () => {
	let active = 0;
	let peak = 0;
	const asyncSchema = z.object({ name: z.string().refine(async name => {
		active++;
		peak = Math.max(peak, active);
		await Promise.resolve();
		active--;
		return name !== "invalid";
	}, "Invalid name") });
	const { users } = setup(asyncSchema, [{ _id: 1, name: "valid" }, { _id: 2, name: "invalid" }]);
	const report = await users.audit();
	expect(report).toMatchObject({ scanned: 2, valid: 1, invalid: 1 });
	expect(report.samples[0].issues[0]).toMatchObject({ path: ["name"], message: "Invalid name" });
	expect(peak).toBe(1);
});

test("does not persist or mutate Zod defaults and transforms", async () => {
	const transforming = z.object({ name: z.string().trim(), enabled: z.boolean().default(true) });
	const document = Object.freeze({ _id: 1, name: "  Marko  " });
	const { users } = setup(transforming, [document]);
	expect((await users.audit()).valid).toBe(1);
	expect(document).toEqual({ _id: 1, name: "  Marko  " });
});

test("supports asynchronous validation of audit filter operands", async () => {
	const asyncSchema = z.object({ name: z.string().refine(async name => name.startsWith("valid")) });
	const { users, raw } = setup(asyncSchema, [{ _id: 1, name: "valid" }]);
	expect((await users.audit({ filter: { name: { $eq: "valid" } } })).valid).toBe(1);
	expect(raw.find).toHaveBeenCalledTimes(1);
	await expect(users.audit({ filter: { name: "invalid" } })).rejects.toThrow(/^Invalid filter:/);
	expect(raw.find).toHaveBeenCalledTimes(1);
});

test("auditing always validates even when CRUD strict mode is disabled", async () => {
	const { users } = setup(schema, [invalid], false);
	expect((await users.audit()).invalid).toBe(1);
});

test("auditing does not replace the synchronous CRUD filter cache with async validation", async () => {
	const { users } = setup(schema, [valid]);
	await users.audit({ filter: { name: "Marko" } });
	expect(() => users.find({ name: "Marko" })).not.toThrow();
});

test("does not open a cursor when already aborted", async () => {
	const controller = new AbortController();
	const reason = new Error("cancelled");
	controller.abort(reason);
	const { users, raw } = setup(schema, [valid]);
	await expect(users.audit({ signal: controller.signal })).rejects.toBe(reason);
	expect(raw.find).not.toHaveBeenCalled();
});

test("passes cancellation to the driver and closes after an interrupted read", async () => {
	const controller = new AbortController();
	const reason = new Error("cancelled");
	const { users, cursor, raw } = setup(schema, [valid]);
	cursor.next.mockImplementationOnce(async () => { controller.abort(reason); return valid; });
	await expect(users.audit({ signal: controller.signal })).rejects.toBe(reason);
	expect(raw.find).toHaveBeenCalledWith({}, { batchSize: 100, signal: controller.signal });
	expect(cursor.close).toHaveBeenCalledTimes(1);
});

test("observes cancellation after an asynchronous refinement completes", async () => {
	const controller = new AbortController();
	const reason = new Error("cancelled during validation");
	const asyncSchema = z.object({ name: z.string().refine(async () => {
		await Promise.resolve();
		controller.abort(reason);
		return true;
	}) });
	const { users, cursor } = setup(asyncSchema, [{ _id: 1, name: "Marko" }]);
	await expect(users.audit({ signal: controller.signal })).rejects.toBe(reason);
	expect(cursor.close).toHaveBeenCalledTimes(1);
});

test("closes the cursor and preserves the original read error if cleanup also fails", async () => {
	const { users, cursor } = setup(schema, [valid]);
	const original = new Error("read failed");
	cursor.next.mockRejectedValueOnce(original);
	cursor.close.mockRejectedValueOnce(new Error("close failed"));
	await expect(users.audit()).rejects.toBe(original);
	expect(cursor.close).toHaveBeenCalledTimes(1);
});

test("closes the cursor when a user refinement throws", async () => {
	const original = new Error("validator failed");
	const throwing = z.object({ name: z.string().refine(() => { throw original; }) });
	const { users, cursor } = setup(throwing, [{ name: "Marko" }]);
	await expect(users.audit()).rejects.toBe(original);
	expect(cursor.close).toHaveBeenCalledTimes(1);
});

test("surfaces cursor cleanup errors after an otherwise successful audit", async () => {
	const { users, cursor } = setup(schema, [valid]);
	const cleanup = new Error("close failed");
	cursor.close.mockRejectedValueOnce(cleanup);
	await expect(users.audit()).rejects.toBe(cleanup);
});
