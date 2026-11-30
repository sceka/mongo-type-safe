import type { Collection } from "mongodb";
import { ObjectId } from "mongodb";
import { z } from "zod";
import { createSafeCollection } from "../src";
import type { SafeUpdate } from "../src";
import { getUpdateFields } from "../src/validation/update-fields";
import { validateUpdate } from "../src/validation/update";

const schema = z.object({
	_id: z.instanceof(ObjectId),
	name: z.string(),
	profile: z.object({
		address: z.object({ city: z.string().trim(), postcode: z.string().optional() }),
		nickname: z.string().nullable(),
		bio: z.string().optional()
	}).optional(),
	stats: z.object({
		views: z.number().int().min(10),
		bonus: z.number().optional(),
		nullable: z.number().nullable(),
		createdAt: z.date()
	}),
	settings: z.object({ enabled: z.boolean().default(true), label: z.string() }),
	tags: z.array(z.string()),
	metadata: z.record(z.string()),
	choice: z.union([z.object({ kind: z.literal("text"), value: z.string() }),
		z.object({ kind: z.literal("number"), value: z.number() })])
});

type User = z.infer<typeof schema>;
type Users = ReturnType<typeof createSafeCollection<typeof schema>>;

describe("typed nested update validation", () => {
	test.each([
		{ $set: { "profile.address.city": "Budva" } },
		{ $set: { "stats.nullable": null } },
		{ $set: { profile: { address: { city: "Bar" }, nickname: null } } },
		{ $set: { choice: { kind: "text", value: "hello" } } },
		{ $set: { tags: ["typescript"], metadata: { source: "npm" } } },
		{ $inc: { "stats.views": 1, "stats.bonus": -2 } },
		{ $inc: { "stats.views": 0 } },
		{ $unset: { "profile.address.postcode": "", "profile.bio": 1 } },
		{ $unset: { profile: true } },
		{ $min: { "stats.views": 10, "profile.address.city": "Bar", "stats.createdAt": new Date() } },
		{ $max: { "stats.views": 50 } },
		{ $setOnInsert: { _id: new ObjectId(), "profile.address.city": "Bar" } },
		{ $set: { "profile.address.city": "Budva" }, $inc: { "stats.views": 1 }, $unset: { "profile.bio": "" } },
		{ $set: {}, $inc: {}, $unset: {} }
	])("accepts %p", update => {
		expect(() => validateUpdate(update, schema)).not.toThrow();
	});

	test.each([
		{ $set: { "profile.address.citty": "Bar" } },
		{ $set: { "profile.address.city": 42 } },
		{ $set: { "stats.views": "ten" } },
		{ $set: { "stats.views": 1 } },
		{ $set: { "profile.address.city": undefined } },
		{ $set: { "profile.address": { postcode: "85000" } } },
		{ $set: { "choice.value": "hello" } },
		{ $set: { choice: { kind: "number", value: "wrong" } } },
		{ $set: { "tags.0": "typescript" } },
		{ $set: { "metadata.source": "npm" } },
		{ $set: { "stats.createdAt.getTime": 1 } },
		{ $set: { _id: new ObjectId() } },
		{ $unset: { _id: "" } },
		{ $inc: { "profile.address.city": 1 } },
		{ $inc: { "stats.views": "one" } },
		{ $inc: { "stats.views": null } },
		{ $inc: { "stats.views": NaN } },
		{ $inc: { "stats.views": Infinity } },
		{ $inc: { "stats.views": -Infinity } },
		{ $inc: { "stats.nullable": 1 } },
		{ $unset: { name: "" } },
		{ $unset: { "profile.address.city": "" } },
		{ $unset: { "profile.nickname": "" } },
		{ $unset: { "settings.enabled": "" } },
		{ $unset: { "profile.bio": false } },
		{ $unset: { "profile.bio": undefined } },
		{ $min: { "stats.views": "one" } },
		{ $max: { "stats.nullable": 1 } },
		{ $setOnInsert: { "profile.address.city": 1 } },
		{ $push: { tags: "typescript" } },
		{ name: "Marko" },
		{ $set: null },
		{ $set: [] },
		{ $set: "invalid" },
		{ $set: undefined },
		{},
		null,
		undefined,
		[],
		[{ $set: { name: "Marko" } }],
		new Date()
	])("rejects %p", update => {
		expect(() => validateUpdate(update, schema)).toThrow(/^Invalid/);
	});

	test.each([
		{ $set: { "stats.views": 10 }, $inc: { "stats.views": 1 } },
		{ $set: { "profile.bio": "hello" }, $unset: { "profile.bio": "" } },
		{ $set: { "profile.address": { city: "Bar" }, "profile.address.city": "Budva" } },
		{ $set: { "profile.address.city": "Budva" }, $unset: { profile: "" } },
		{ $set: { "stats.views": 10 }, $setOnInsert: { "stats.views": 20 } }
	])("rejects conflicting paths in %p", update => {
		expect(() => validateUpdate(update, schema)).toThrow(/conflict/);
	});

	test("normalizes Zod values without mutating the input", () => {
		const address = Object.freeze({ city: "  Bar  " });
		const input = Object.freeze({ $set: Object.freeze({ "profile.address": address }) });
		const normalized = validateUpdate(input, schema);
		expect(normalized.$set?.["profile.address"]).toEqual({ city: "Bar" });
		expect(input.$set["profile.address"].city).toBe("  Bar  ");
		expect(normalized).not.toBe(input);
	});

	test("uses parsed defaults for object replacements", () => {
		const update = validateUpdate({ $set: { settings: { label: "main" } } }, schema);
		expect(update.$set?.settings).toEqual({ enabled: true, label: "main" });
	});

	test("treats an increment as a delta, including negative values", () => {
		expect(validateUpdate({ $inc: { "stats.views": -1 } }, schema).$inc?.["stats.views"]).toBe(-1);
	});

	test("checks conflicts even if unrelated names sort between a parent and child", () => {
		const conflictSchema = z.object({ a: z.object({ b: z.number() }), "a-b": z.number() });
		expect(() => validateUpdate({ $set: { a: { b: 1 }, "a-b": 1, "a.b": 2 } }, conflictSchema))
			.toThrow(/conflict/);
	});

	test("reuses metadata and handles optional/default wrapper order", () => {
		const optionality = z.object({
			optional: z.string().optional(),
			optionalDefault: z.string().optional().default("x"),
			defaultOptional: z.string().default("x").optional(),
			unionOptional: z.union([z.string(), z.undefined()]),
			catchOptional: z.string().optional().catch("x"),
			catchRequired: z.string().catch("x")
		});
		expect(getUpdateFields(optionality)).toBe(getUpdateFields(optionality));
		expect(() => validateUpdate({ $unset: { optional: "", defaultOptional: "", unionOptional: "", catchOptional: "" } }, optionality))
			.not.toThrow();
		for (const path of ["optionalDefault", "catchRequired"]) {
			expect(() => validateUpdate({ $unset: { [path]: "" } }, optionality)).toThrow(/required/);
		}
	});
});

const operations: [string, (users: Users, update: SafeUpdate<User>) => unknown][] = [
	["updateOne", (users, update) => users.updateOne({ name: "Marko" }, update)],
	["updateMany", (users, update) => users.updateMany({ name: "Marko" }, update)],
	["findOneAndUpdate", (users, update) => users.findOneAndUpdate({ name: "Marko" }, update, { returnDocument: "after" })]
];

describe.each(operations)("%s nested updates", (method, execute) => {
	function setup(strict = true) {
		const driver = jest.fn();
		const collection = { [method]: driver } as unknown as Collection<User>;
		return { driver, users: createSafeCollection(collection, schema, { strict }) };
	}

	test("forwards validated and normalized update values", () => {
		const { driver, users } = setup();
		const update: SafeUpdate<User> = { $set: { "profile.address.city": "  Budva  " }, $inc: { "stats.views": 1 } };
		execute(users, update);
		expect(driver).toHaveBeenCalledTimes(1);
		expect(driver.mock.calls[0][1]).toEqual({ $set: { "profile.address.city": "Budva" }, $inc: { "stats.views": 1 } });
		expect(update.$set?.["profile.address.city"]).toBe("  Budva  ");
	});

	test("blocks invalid updates before the driver is called", () => {
		const { driver, users } = setup();
		const invalid = { $unset: { "profile.address.city": "" } } as unknown as SafeUpdate<User>;
		expect(() => execute(users, invalid)).toThrow(/required/);
		expect(driver).not.toHaveBeenCalled();
	});

	test("preserves the raw object when runtime validation is disabled", () => {
		const { driver, users } = setup(false);
		const invalid = { $inc: { "stats.views": "one" } } as unknown as SafeUpdate<User>;
		execute(users, invalid);
		expect(driver.mock.calls[0][1]).toBe(invalid);
	});
});
