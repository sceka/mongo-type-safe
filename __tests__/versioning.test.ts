import { ObjectId } from "mongodb";
import type { Collection } from "mongodb";
import { createSafeCollection, VersionConflictError, z } from "../src";

const schema = z.object({ name: z.string().trim(), version: z.number().int().nonnegative().default(0),
	tags: z.array(z.string().trim()).default([]), views: z.number().default(0) });

function setup(strict = true) {
	const driver = {
		updateOne: jest.fn(async (_filter: unknown, _update: unknown, _options: unknown) => ({ acknowledged: true, matchedCount: 1, modifiedCount: 1 })),
		deleteOne: jest.fn(async (_filter: unknown, _options: unknown) => ({ acknowledged: true, deletedCount: 1 })),
		writeConcern: undefined as { w: number } | undefined
	};
	const users = createSafeCollection(driver as unknown as Collection<z.output<typeof schema>>, schema, { strict });
	return { driver, users, guarded: users.versioned("version") };
}

test("patches use one conditional write and return the next version with the native result", async () => {
	const { driver, guarded } = setup();
	const id = new ObjectId();
	const fields = Object.freeze({ name: " Marko " });
	const { patchById } = guarded;
	const saved = await patchById(id, 2, fields, { comment: "test" });
	expect(saved).toEqual({ version: 3, result: { acknowledged: true, matchedCount: 1, modifiedCount: 1 } });
	expect(driver.updateOne).toHaveBeenCalledTimes(1);
	expect(driver.updateOne).toHaveBeenCalledWith({ _id: { $eq: id }, version: { $eq: 2 } },
		{ $set: { name: "Marko" }, $inc: { version: 1 } }, { comment: "test", upsert: false, collation: { locale: "simple" } });
	expect(fields.name).toBe(" Marko ");
});

test("atomic operators and arrays compose with the managed increment", async () => {
	const { driver, guarded } = setup();
	await guarded.updateById(new ObjectId(), 0, { $inc: { views: 2 }, $addToSet: { tags: { $each: [" ts "] } } });
	expect(driver.updateOne.mock.calls[0][1]).toEqual({ $inc: { views: 2, version: 1 }, $addToSet: { tags: { $each: ["ts"] } } });
});

test("missing or stale matches produce an identifiable conflict without another read", async () => {
	const { driver, guarded } = setup();
	const id = new ObjectId();
	driver.updateOne.mockResolvedValueOnce({ acknowledged: true, matchedCount: 0, modifiedCount: 0 });
	await expect(guarded.patchById(id, 7, { name: "A" })).rejects.toMatchObject({
		name: "VersionConflictError", code: "VERSION_CONFLICT", id, versionKey: "version", expectedVersion: 7
	});
	const failure = new VersionConflictError(id, "version", 7);
	expect(failure).toBeInstanceOf(Error);
	expect(failure).toBeInstanceOf(VersionConflictError);
});

test.each([-1, 0.5, NaN, Infinity, Number.MAX_SAFE_INTEGER + 1, "0", null])("invalid expected versions never write: %p", async value => {
	const { driver, guarded } = setup();
	await expect(guarded.patchById(new ObjectId(), value as never, { name: "A" })).rejects.toThrow(/version/i);
	expect(driver.updateOne).not.toHaveBeenCalled();
});

test("overflow and schema bounds are checked before writes", async () => {
	const { driver, guarded } = setup();
	await expect(guarded.patchById(new ObjectId(), Number.MAX_SAFE_INTEGER, { name: "A" })).rejects.toThrow(/safe integer/);
	const capped = createSafeCollection(driver as unknown as Collection<{ version: number; name: string }>,
		z.object({ version: z.number().int().max(2), name: z.string() })).versioned("version");
	await expect(capped.patchById(new ObjectId(), 2, { name: "A" })).rejects.toThrow(/schema unchanged/);
	expect(driver.updateOne).not.toHaveBeenCalled();
});

test.each([
	{ $set: { version: 4 } }, { $inc: { version: 1 } }, { $max: { version: 9 } },
	{ $setOnInsert: { version: 0 } }, { $unset: { version: "" } }, { $set: { name: 2 } },
	{ $push: { tags: 5 } }, {}, { name: "A" }
])("invalid updates and manual counter changes never write: %p", async update => {
	const { driver, guarded } = setup(false);
	await expect(guarded.updateById(new ObjectId(), 0, update as never)).rejects.toThrow();
	expect(driver.updateOne).not.toHaveBeenCalled();
});

test.each([{}, null, [], undefined])("empty or malformed patch fields are rejected: %p", async fields => {
	const { driver, guarded } = setup();
	await expect(guarded.patchById(new ObjectId(), 0, fields as never)).rejects.toThrow();
	expect(driver.updateOne).not.toHaveBeenCalled();
});

test.each([{ upsert: true }, { writeConcern: { w: 0 } }, { collation: { locale: "en" } }, null, []])(
	"unsafe or malformed options never write: %p", async options => {
		const { driver, guarded } = setup();
		await expect(guarded.patchById(new ObjectId(), 0, { name: "A" }, options as never)).rejects.toThrow();
		expect(driver.updateOne).not.toHaveBeenCalled();
	});

test("inherited unacknowledged write concern is rejected unless explicitly overridden", async () => {
	const { driver, guarded } = setup();
	driver.writeConcern = { w: 0 };
	await expect(guarded.patchById(new ObjectId(), 0, { name: "A" })).rejects.toThrow(/acknowledged/);
	await guarded.patchById(new ObjectId(), 0, { name: "A" }, { writeConcern: { w: 1 } });
	expect(driver.updateOne).toHaveBeenCalledTimes(1);
});

test("unexpected unacknowledged results and driver errors are not reported as version conflicts", async () => {
	const { driver, guarded } = setup();
	driver.updateOne.mockResolvedValueOnce({ acknowledged: false, matchedCount: 0, modifiedCount: 0 });
	await expect(guarded.patchById(new ObjectId(), 0, { name: "A" })).rejects.toThrow(/outcome is unknown/);
	const failure = new Error("network failure");
	driver.updateOne.mockRejectedValueOnce(failure);
	await expect(guarded.patchById(new ObjectId(), 0, { name: "A" })).rejects.toBe(failure);
});

test.each([
	z.object({ version: z.string() }), z.object({ version: z.number().optional() }),
	z.object({ version: z.number().nullable() }), z.object({ version: z.number().transform(n => n + 1) }), z.object({})
])("versioned requires a known required numeric root field", validator => {
	const raw = {} as Collection<z.output<typeof validator>>;
	expect(() => createSafeCollection(raw, validator).versioned("version" as never)).toThrow(/required numeric root/);
});

test("custom root key and counter schema values are respected", async () => {
	const { driver } = setup();
	const customSchema = z.object({ _id: z.string(), revision: z.number().int().min(5), name: z.string() });
	const custom = createSafeCollection(driver as unknown as Collection<z.output<typeof customSchema>>, customSchema).versioned("revision");
	await expect(custom.patchById("id", 0, { name: "A" })).rejects.toThrow(/schema unchanged/);
	await custom.patchById("id", 5, { name: "A" });
	expect(driver.updateOne.mock.calls[0][0]).toEqual({ _id: { $eq: "id" }, revision: { $eq: 5 } });
});

test("conditional deletes return the native result and distinguish conflicts", async () => {
	const { driver, guarded } = setup();
	const id = new ObjectId();
	expect(await guarded.deleteById(id, 2, { comment: "delete" })).toEqual({ acknowledged: true, deletedCount: 1 });
	expect(driver.deleteOne).toHaveBeenCalledWith({ _id: { $eq: id }, version: { $eq: 2 } },
		{ comment: "delete", collation: { locale: "simple" } });
	driver.deleteOne.mockResolvedValueOnce({ acknowledged: true, deletedCount: 0 });
	await expect(guarded.deleteById(id, 2)).rejects.toBeInstanceOf(VersionConflictError);
	driver.deleteOne.mockResolvedValueOnce({ acknowledged: false, deletedCount: 0 });
	await expect(guarded.deleteById(id, 2)).rejects.toThrow(/outcome is unknown/);
});

test("missing and malformed IDs are rejected even on a loose collection", async () => {
	const { driver, guarded } = setup(false);
	await expect(guarded.patchById(undefined as never, 0, { name: "A" })).rejects.toThrow(/identifier is required/);
	await expect(guarded.deleteById({ $ne: null } as never, 0)).rejects.toThrow(/Invalid filter/);
	expect(driver.updateOne).not.toHaveBeenCalled();
	expect(driver.deleteOne).not.toHaveBeenCalled();
});
