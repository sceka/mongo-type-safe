import { ObjectId } from "mongodb";
import type { Collection } from "mongodb";
import { z } from "zod";
import { createSafeCollection } from "../src";

const schema = z.object({
	name: z.string().trim(),
	views: z.number().default(0),
	createdAt: z.date().default(() => new Date("2026-01-01"))
}).strict();

function setup<TSchema extends z.AnyZodObject>(validator: TSchema, strict = true) {
	const driver = {
		insertOne: jest.fn(async (document: Record<string, unknown>, _options: unknown) => {
			document._id ??= new ObjectId();
			return { acknowledged: true, insertedId: document._id };
		}),
		insertMany: jest.fn(async (_documents: unknown, _options: unknown) => ({ insertedCount: 2 })),
		replaceOne: jest.fn(async (_filter: unknown, _document: unknown, _options: unknown) => ({ modifiedCount: 1 })),
		findOneAndReplace: jest.fn(async (_filter: unknown, _document: unknown, _options?: unknown) => ({})),
		findOne: jest.fn(async (_filter: unknown, _options: unknown) => null),
		find: jest.fn((_filter: unknown, _options: unknown) => ({ toArray: jest.fn(async () => [{ name: "Marko" }]) }))
	};
	const users = createSafeCollection(driver as unknown as Collection<z.output<TSchema>>, validator, { strict });
	return { driver, users };
}

test("inserts parsed defaults and transforms without mutating the input", async () => {
	const { users, driver } = setup(schema);
	const input = Object.freeze({ name: "  Marko  " });
	const result = await users.insertOne(input);
	expect(driver.insertOne.mock.calls[0][0]).toEqual({ name: "Marko", views: 0, createdAt: new Date("2026-01-01"), _id: result.insertedId });
	expect(input).toEqual({ name: "  Marko  " });
});

test("preserves an implicit _id even with a strict application schema", async () => {
	const { users } = setup(schema);
	const _id = new ObjectId();
	expect((await users.insertOne({ _id, name: "Marko" })).insertedId).toBe(_id);
});

test("validates and transforms an explicitly modeled _id", async () => {
	const validator = z.object({ _id: z.string().transform(value => value.toUpperCase()), name: z.string() });
	const { users, driver } = setup(validator);
	await users.insertOne({ _id: "custom", name: "Marko" });
	expect(driver.insertOne.mock.calls[0][0]._id).toBe("CUSTOM");
});

test("does not bypass unknown-field validation when preserving implicit _id", () => {
	const { users, driver } = setup(schema);
	const input = { _id: new ObjectId(), name: "Marko", rogue: true };
	expect(() => users.insertOne(input)).toThrow(/Unrecognized/);
	expect(driver.insertOne).not.toHaveBeenCalled();
});

test("parses insertMany documents and forwards driver options", async () => {
	const { users, driver } = setup(schema);
	const documents = Object.freeze([Object.freeze({ name: " A " }), Object.freeze({ name: " B " })]);
	const options = { ordered: false };
	await users.insertMany(documents, options);
	expect(driver.insertMany).toHaveBeenCalledWith([
		{ name: "A", views: 0, createdAt: new Date("2026-01-01") },
		{ name: "B", views: 0, createdAt: new Date("2026-01-01") }
	], options);
	expect(documents[0].name).toBe(" A ");
});

test("validates the complete batch before invoking the driver", () => {
	const { users, driver } = setup(schema);
	const bad = { name: 123 } as unknown as z.input<typeof schema>;
	expect(() => users.insertMany([{ name: "Valid" }, bad], { ordered: false })).toThrow();
	expect(driver.insertMany).not.toHaveBeenCalled();
});

test("replacement operations also write parsed document inputs", async () => {
	const { users, driver } = setup(schema);
	await users.replaceOne({ name: "Old" }, { name: " New " });
	await users.findOneAndReplace({ name: "Old" }, { name: " New " }, { returnDocument: "after" });
	for (const mock of [driver.replaceOne, driver.findOneAndReplace]) {
		expect(mock.mock.calls[0][1]).toEqual({ name: "New", views: 0, createdAt: new Date("2026-01-01") });
	}
});

test("strict: false forwards the original input without applying defaults", async () => {
	const { users, driver } = setup(schema, false);
	const input = { name: " Marko " };
	await users.insertOne(input);
	expect(driver.insertOne.mock.calls[0][0]).toBe(input);
	expect(input).not.toHaveProperty("views");
});

test("findMany returns an array and supports omitted filters and driver limits", async () => {
	const { users, driver } = setup(schema);
	expect(await users.findMany()).toEqual([{ name: "Marko" }]);
	expect(driver.find).toHaveBeenCalledWith({}, undefined);
	await users.findMany({ views: { $gte: 1 } }, { limit: 20 });
	expect(driver.find).toHaveBeenLastCalledWith({ views: { $gte: 1 } }, { limit: 20 });
});

test("find and findOne support empty default filters", async () => {
	const { users, driver } = setup(schema);
	users.find();
	await users.findOne();
	expect(driver.find).toHaveBeenCalledWith({}, undefined);
	expect(driver.findOne).toHaveBeenCalledWith({}, undefined);
});

test("findMany validates implicit ObjectId filters", async () => {
	const { users, driver } = setup(schema);
	const _id = new ObjectId();
	await users.findMany({ _id });
	expect(driver.find).toHaveBeenCalledWith({ _id }, undefined);
	expect(() => users.findMany({ _id: "wrong" } as never)).toThrow(/Invalid filter/);
});

test("findMany rejects invalid nested values before reading", () => {
	const { users, driver } = setup(schema);
	expect(() => users.findMany({ views: "wrong" } as never)).toThrow();
	expect(driver.find).not.toHaveBeenCalled();
});
