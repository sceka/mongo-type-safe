import type { Collection } from "mongodb";
import { createSafeCollection, z } from "../src";
import { validateUpdate } from "../src/validation/update";

const schema = z.object({
	name: z.string(), tags: z.array(z.string().trim().min(1)).max(3).default([]),
	items: z.array(z.object({ sku: z.string().trim(), quantity: z.number().int().positive() }).strict()),
	settings: z.object({ favorites: z.array(z.number()).optional() }),
	nullable: z.array(z.string()).nullable(), tuple: z.tuple([z.string(), z.number()]),
	choice: z.union([z.array(z.string()), z.array(z.number())]),
	matrix: z.array(z.array(z.number()))
});

test.each([
	{ $push: { tags: "ts" } },
	{ $addToSet: { tags: { $each: ["ts", "mongo"] } } },
	{ $pullAll: { tags: ["old", "legacy"] } },
	{ $push: { items: { sku: "a", quantity: 1 }, "settings.favorites": 5 } },
	{ $push: { matrix: [1, 2] } },
	{ $push: { matrix: { $each: [[1, 2], [3]] } } },
	{ $push: { tags: { $each: [] } } },
	{ $push: {}, $addToSet: {}, $pullAll: {} }
])("accepts supported array update %p", update => {
	expect(() => validateUpdate(update, schema)).not.toThrow();
});

test.each([
	{ $push: { tags: 5 } }, { $addToSet: { name: "x" } },
	{ $push: { tags: ["a", "b"] } }, { $pullAll: { tags: "a" } },
	{ $push: { items: { sku: "a" } } }, { $push: { items: { sku: "a", quantity: 0 } } },
	{ $push: { items: { sku: "a", quantity: 1, extra: true } } },
	{ $push: { tags: { $each: ["a", 5] } } }, { $addToSet: { tags: { $each: "a" } } },
	{ $push: { tags: { $each: ["a"], $slice: 2 } } },
	{ $push: { tags: { $position: 0 } } }, { $push: { tags: { $each: ["a"], extra: 1 } } },
	{ $push: { nullable: "a" } }, { $push: { tuple: "a" } }, { $push: { choice: "a" } },
	{ $push: { "tags.0": "a" } }, { $push: { "items.$.sku": "a" } },
	{ $pullAll: { tags: { $in: ["a"] } } }, { $pullAll: { tags: [undefined] } },
	{ $push: { tags: undefined } }, { $push: { tags: { $each: Array(1) } } },
	{ $push: { tags: "a" }, $pullAll: { tags: ["b"] } },
	{ $push: { "settings.favorites": 1 }, $set: { settings: { favorites: [] } } }
])("rejects invalid array update %p", update => {
	expect(() => validateUpdate(update, schema)).toThrow(/^Invalid/);
});

test("normalizes each item and preserves frozen caller inputs", () => {
	const each = Object.freeze([Object.freeze({ sku: " a ", quantity: 1 })]);
	const input = Object.freeze({ $push: Object.freeze({ items: Object.freeze({ $each: each }) }) });
	expect(validateUpdate(input, schema)).toEqual({ $push: { items: { $each: [{ sku: "a", quantity: 1 }] } } });
	expect(each[0].sku).toBe(" a ");
	expect(validateUpdate({ $pullAll: { tags: [" old "] } }, schema)).toEqual({ $pullAll: { tags: ["old"] } });
});

test("parses item defaults without applying array length checks to operands", () => {
	const defaults = z.object({ items: z.array(z.object({ name: z.string(), enabled: z.boolean().default(true) })).max(1) });
	expect(validateUpdate({ $push: { items: { $each: [{ name: "a" }, { name: "b" }] } } }, defaults))
		.toEqual({ $push: { items: { $each: [{ name: "a", enabled: true }, { name: "b", enabled: true }] } } });
});

test("supports optional, readonly, refined and explicit undefined union arrays", () => {
	const wrapped = z.object({
		a: z.array(z.string()).optional(), b: z.array(z.string()).readonly(),
		c: z.array(z.string()).refine(items => items.length > 0),
		d: z.union([z.array(z.string()), z.undefined()])
	});
	expect(() => validateUpdate({ $push: { a: "a", b: "b", c: "c", d: "d" } }, wrapped)).not.toThrow();
});

test("rejects item parsing that produces undefined and preserves thrown validator errors", () => {
	const invalid = z.object({ items: z.array(z.string().transform(() => undefined)) });
	expect(() => validateUpdate({ $push: { items: "a" } }, invalid)).toThrow(/produced undefined/);
	const failure = new Error("validator failed");
	const throwing = z.object({ items: z.array(z.string().transform(() => { throw failure; })) });
	expect(() => validateUpdate({ $push: { items: "a" } }, throwing)).toThrow(failure);
});

test("array operators preserve immutable identifier rules", () => {
	const custom = z.object({ _id: z.array(z.string()) });
	expect(() => validateUpdate({ $push: { _id: "a" } }, custom)).toThrow(/immutable/);
});

test("all update methods normalize arrays; strict: false forwards the original object", async () => {
	const driver = {
		updateOne: jest.fn(async (_filter: unknown, _update: unknown, _options: unknown) => ({})),
		updateMany: jest.fn(async (_filter: unknown, _update: unknown, _options: unknown) => ({})),
		findOneAndUpdate: jest.fn(async (_filter: unknown, _update: unknown, _options?: unknown) => null)
	};
	const raw = driver as unknown as Collection<z.output<typeof schema>>;
	const safe = createSafeCollection(raw, schema);
	const update = { $addToSet: { tags: { $each: [" a "] } } };
	await safe.updateOne({}, update);
	await safe.updateMany({}, update);
	await safe.findOneAndUpdate({}, update);
	for (const mock of [driver.updateOne, driver.updateMany, driver.findOneAndUpdate]) {
		expect(mock.mock.calls[0][1]).toEqual({ $addToSet: { tags: { $each: ["a"] } } });
	}
	await createSafeCollection(raw, schema, { strict: false }).updateOne({}, update);
	expect(driver.updateOne.mock.calls[1][1]).toBe(update);
	expect(() => safe.updateOne({}, { $push: { tags: 5 } } as never)).toThrow();
	expect(driver.updateOne).toHaveBeenCalledTimes(2);
});
