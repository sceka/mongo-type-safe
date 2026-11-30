import { Collection, ObjectId } from "mongodb";
import { z } from "zod";
import { createSafeCollection, TypedFilter } from "../src";
import { createFilterSchema } from "../src/validation/filter-schema";
import { validateFilter, validateFilterOperators } from "../src/util/validate";

const schema = z.object({
	_id: z.instanceof(ObjectId),
	profile: z.object({
		address: z.object({ city: z.string(), postcode: z.string().optional() }),
		active: z.boolean(),
		nickname: z.string().nullable()
	}).nullable().optional(),
	stats: z.object({ views: z.number(), createdAt: z.date() }),
	tags: z.array(z.string()),
	contacts: z.array(z.object({ email: z.string() })),
	metadata: z.record(z.string()),
	preferences: z.union([
		z.object({ kind: z.literal("theme"), value: z.enum(["light", "dark"]) }),
		z.object({ kind: z.literal("count"), value: z.number() })
	])
});

type User = z.infer<typeof schema>;
type Users = ReturnType<typeof createSafeCollection<typeof schema>>;

describe("nested filter validation", () => {
	test.each([
		{ "profile.address.city": "Podgorica" },
		{ "profile.address.city": { $in: ["Podgorica", "Bar"], $regex: /^P/ } },
		{ "profile.address.city": { $gt: "A" } },
		{ "profile.address.postcode": { $exists: false } },
		{ "profile.active": false, "profile.nickname": null },
		{ "stats.views": { $gt: 10, $lte: 50, $not: { $eq: 25 } } },
		{ "stats.createdAt": { $gte: new Date("2025-01-01") } },
		{ "preferences.value": { $in: ["light", "dark", 10] } },
		{ _id: new ObjectId() },
		{ $or: [{ "profile.address.city": "Bar" }, { "stats.views": { $gte: 100 } }] },
		{ $and: [{ $nor: [{ "profile.active": false }] }, { "stats.views": 10 }] },
		{ profile: { address: { city: "Bar" }, active: true, nickname: null } },
		{ tags: ["typescript"], metadata: { source: "npm" } },
		{}
	])("accepts %p", filter => {
		expect(() => validateFilter(filter, schema)).not.toThrow();
	});

	test.each([
		{ "profile.address.citty": "Bar" },
		{ "profile.address.city": 42 },
		{ "profile.address.city": null },
		{ "stats.views": { $gte: "ten" } },
		{ "stats.views": { $regex: /ten/ } },
		{ "stats.views": { $in: [10, "twenty"] } },
		{ "profile.active": { $gt: true } },
		{ "profile.address.city": { $exists: "yes" } },
		{ "stats.createdAt": { $gte: "2025-01-01" } },
		{ "stats.createdAt.getTime": 1 },
		{ "_id.id": new Uint8Array() },
		{ "tags.0": "typescript" },
		{ "contacts.email": "marko@example.com" },
		{ "metadata.source": "npm" },
		{ "profile..address.city": "Bar" },
		{ "profile.address.city.extra": "Bar" },
		{ "profile.address.city": { $eq: "Bar" }, "stats.views": { $bogus: 1 } },
		{ "profile.address": { $bogus: 1 } },
		{ $or: [{ "profile.address.city": "Bar" }, { "stats.views": "ten" }] },
		{ $and: [{ "stats.views": 10 }, { $nor: [{ "profile.active": "yes" }] }] },
		{ $not: { "stats.views": 10 } },
		{ "stats.views": { $not: { $bogus: 1 } } },
		{ $or: [] },
		{ $and: "invalid" },
		null,
		[],
		"invalid",
		undefined
	])("rejects %p", filter => {
		expect(() => validateFilter(filter, schema)).toThrow(/^Invalid filter:/);
	});

	test("reuses compiled schemas and leaves query values untouched", () => {
		const filter = { "profile.address.city": { $regex: /^Bar/ } };
		expect(createFilterSchema(schema)).toBe(createFilterSchema(schema));
		expect(validateFilter(filter, schema)).toBe(filter);
		expect(filter["profile.address.city"].$regex).toBeInstanceOf(RegExp);
	});

	test("operator traversal checks later siblings and later logical branches", () => {
		expect(() => validateFilterOperators({ name: { $eq: "Marko" }, age: { $bogus: 1 } }))
			.toThrow("Invalid filter operator: $bogus");
		expect(() => validateFilterOperators({ $or: [{ age: 1 }, { age: { $bogus: 1 } }] }))
			.toThrow("Invalid filter operator: $bogus");
	});
});

const operations: [string, (users: Users, filter: TypedFilter<User>) => unknown][] = [
	["find", (users, filter) => users.find(filter)],
	["findOne", (users, filter) => users.findOne(filter)],
	["updateOne", (users, filter) => users.updateOne(filter, { $set: { tags: [] } })],
	["updateMany", (users, filter) => users.updateMany(filter, { $set: { tags: [] } })],
	["findOneAndUpdate", (users, filter) => users.findOneAndUpdate(filter, { $set: { tags: [] } })],
	["deleteOne", (users, filter) => users.deleteOne(filter)],
	["deleteMany", (users, filter) => users.deleteMany(filter)],
	["findOneAndDelete", (users, filter) => users.findOneAndDelete(filter)],
	["replaceOne", (users, filter) => users.replaceOne(filter, replacement)],
	["findOneAndReplace", (users, filter) => users.findOneAndReplace(filter, replacement)],
	["countDocuments", (users, filter) => users.countDocuments(filter)],
	["distinct", (users, filter) => users.distinct("tags", filter)]
];

const replacement: User = {
	_id: new ObjectId(),
	stats: { views: 10, createdAt: new Date() },
	tags: [], contacts: [], metadata: {},
	preferences: { kind: "theme", value: "light" }
};

describe.each(operations)("%s nested filters", (method, execute) => {
	function setup(strict = true) {
		const driver = jest.fn();
		// Only the selected driver method is needed to verify this delegation boundary.
		const collection = { [method]: driver } as unknown as Collection<User>;
		return { driver, users: createSafeCollection(collection, schema, { strict }) };
	}

	test("forwards a valid dotted filter unchanged", () => {
		const { driver, users } = setup();
		const filter: TypedFilter<User> = { "profile.address.city": "Bar" };
		execute(users, filter);
		expect(driver).toHaveBeenCalledTimes(1);
		const filterArgument = method === "distinct" ? 1 : 0;
		expect(driver.mock.calls[0][filterArgument]).toBe(filter);
	});

	test("rejects invalid values before invoking the driver", () => {
		const { driver, users } = setup();
		const filter = { "profile.address.city": 42 } as unknown as TypedFilter<User>;
		expect(() => execute(users, filter)).toThrow(/^Invalid filter:/);
		expect(driver).not.toHaveBeenCalled();
	});

	test("preserves the strict: false runtime opt-out", () => {
		const { driver, users } = setup(false);
		const filter = { "profile.address.city": 42 } as unknown as TypedFilter<User>;
		execute(users, filter);
		expect(driver).toHaveBeenCalledTimes(1);
	});
});
