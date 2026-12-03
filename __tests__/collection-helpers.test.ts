import { ObjectId } from "mongodb";
import type { Collection } from "mongodb";
import { createSafeCollection, z } from "../src";

const schema = z.object({
	name: z.string().trim().min(1), views: z.number(),
	profile: z.object({ city: z.string(), bio: z.string().optional() })
});

function setup(strict = true) {
	const driver = {
		findOne: jest.fn(async (_filter: unknown, _options: unknown) => null),
		updateOne: jest.fn(async (_filter: unknown, _update: unknown, _options: unknown) => ({ matchedCount: 1 })),
		deleteOne: jest.fn(async (_filter: unknown, _options: unknown) => ({ deletedCount: 1 }))
	};
	return { driver, users: createSafeCollection(driver as unknown as Collection<z.output<typeof schema>>, schema, { strict }) };
}

test("findById forwards read options and a missing result", async () => {
	const { users, driver } = setup();
	const id = new ObjectId();
	expect(await users.findById(id, { projection: { name: 1 } })).toBeNull();
	expect(driver.findOne).toHaveBeenCalledWith({ _id: { $eq: id } }, { projection: { name: 1 } });
});

test("patches reuse parsing and preserve caller data and driver options", async () => {
	const { users, driver } = setup();
	const id = new ObjectId();
	const fields = Object.freeze({ name: " Marko ", "profile.city": "Bar" });
	const options = { upsert: false };
	await users.patchById(id, fields, options);
	expect(driver.updateOne).toHaveBeenCalledWith({ _id: { $eq: id } }, {
		$set: { name: "Marko", "profile.city": "Bar" }
	}, options);
	expect(fields.name).toBe(" Marko ");
	await users.patchOne({ views: { $gte: 10 } }, { views: 5 });
	expect(driver.updateOne).toHaveBeenLastCalledWith({ views: { $gte: 10 } }, { $set: { views: 5 } }, undefined);
});

test.each([
	{ views: "invalid" }, { unknown: true }, { _id: new ObjectId() },
	{ name: undefined }, { $inc: { views: 1 } },
	{ profile: { city: "Bar" }, "profile.city": "Budva" }
])("rejects invalid patch fields before writing: %p", fields => {
	const { users, driver } = setup();
	expect(() => users.patchById(new ObjectId(), fields as never)).toThrow();
	expect(driver.updateOne).not.toHaveBeenCalled();
});

test("patchOne validates its filter before writing", () => {
	const { users, driver } = setup();
	expect(() => users.patchOne({ views: "wrong" } as never, { name: "Marko" })).toThrow();
	expect(driver.updateOne).not.toHaveBeenCalled();
});

test.each([{}, null, [], undefined])("rejects empty or malformed patches even without runtime schema checks: %p", fields => {
	const { users, driver } = setup(false);
	expect(() => users.patchOne({}, fields as never)).toThrow(/nonempty object/);
	expect(driver.updateOne).not.toHaveBeenCalled();
});

test("deleteById forwards native delete options", async () => {
	const { users, driver } = setup();
	const id = new ObjectId();
	expect(await users.deleteById(id, { hint: "_id_" })).toEqual({ deletedCount: 1 });
	expect(driver.deleteOne).toHaveBeenCalledWith({ _id: { $eq: id } }, { hint: "_id_" });
});

test("by-ID helpers reject missing IDs even when schema validation is disabled", () => {
	const { users, driver } = setup(false);
	expect(() => users.findById(undefined as never)).toThrow(/identifier is required/);
	expect(() => users.patchById(undefined as never, { name: "Marko" })).toThrow(/identifier is required/);
	expect(() => users.deleteById(undefined as never)).toThrow(/identifier is required/);
	expect(driver.findOne).not.toHaveBeenCalled();
	expect(driver.updateOne).not.toHaveBeenCalled();
	expect(driver.deleteOne).not.toHaveBeenCalled();
});

test("ObjectId-looking strings are not silently converted", () => {
	const { users, driver } = setup();
	expect(() => users.findById(new ObjectId().toHexString() as never)).toThrow(/Invalid filter/);
	expect(driver.findOne).not.toHaveBeenCalled();
});

test("an operator-shaped ID stays an equality value when schema checks are disabled", async () => {
	const { users, driver } = setup(false);
	const id = { $ne: null };
	await users.deleteById(id as never);
	expect(driver.deleteOne).toHaveBeenCalledWith({ _id: { $eq: id } }, undefined);
});

test("strict: false patches preserve unparsed field values", async () => {
	const { users, driver } = setup(false);
	await users.patchOne({}, { name: " raw " });
	expect(driver.updateOne).toHaveBeenCalledWith({}, { $set: { name: " raw " } }, undefined);
});

test("helpers can be destructured without losing their collection", async () => {
	const { users, driver } = setup();
	const { findById, patchById, deleteById } = users;
	const id = new ObjectId();
	await findById(id);
	await patchById(id, { name: "Marko" });
	await deleteById(id);
	expect(driver.findOne).toHaveBeenCalledTimes(1);
	expect(driver.updateOne).toHaveBeenCalledTimes(1);
	expect(driver.deleteOne).toHaveBeenCalledTimes(1);
});
