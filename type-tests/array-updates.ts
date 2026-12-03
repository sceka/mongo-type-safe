import { z, type SafeUpdate } from "../src";
import type { Collection } from "mongodb";
import { createSafeCollection } from "../src";

const schema = z.object({
	name: z.string(), tags: z.array(z.string()).default([]),
	items: z.array(z.object({ sku: z.string(), quantity: z.number() })),
	settings: z.object({ favorites: z.array(z.number()).optional() }),
	nullable: z.array(z.string()).nullable(),
	tuple: z.tuple([z.string(), z.number()]),
	choice: z.union([z.array(z.string()), z.array(z.number())]),
	matrix: z.array(z.array(z.number()))
});
declare const raw: Collection<z.output<typeof schema>>;
const products = createSafeCollection(raw, schema);
products.updateOne({}, { $push: { tags: "typescript", "settings.favorites": 5 } });
products.updateMany({}, { $addToSet: { tags: { $each: ["typescript", "mongodb"] as const } } });
products.findOneAndUpdate({}, { $pullAll: { tags: ["old"], items: [{ sku: "a", quantity: 1 }] } });
products.updateOne({}, { $push: { items: { sku: "b", quantity: 2 }, matrix: [1, 2] } });
products.updateOne({}, { $push: { matrix: { $each: [[1], [2]] } } });
const readonlyUpdate: SafeUpdate<{ tags: readonly string[] }> = { $push: { tags: "x" }, $pullAll: { tags: ["y"] } };
// @ts-expect-error The element type is checked.
products.updateOne({}, { $push: { tags: 5 } });
// @ts-expect-error Every $each item is checked.
products.updateOne({}, { $addToSet: { tags: { $each: ["a", 5] } } });
// @ts-expect-error Non-array fields are excluded.
products.updateOne({}, { $push: { name: "x" } });
// @ts-expect-error An item is required, not an array of items, unless using $each.
products.updateOne({}, { $push: { tags: ["a", "b"] } });
// @ts-expect-error pullAll requires a list of values, not an operator predicate.
products.updateOne({}, { $pullAll: { tags: { $in: ["a"] } } });
// @ts-expect-error Object items must include their required fields.
products.updateOne({}, { $push: { items: { sku: "b" } } });
// @ts-expect-error Nullable arrays cannot safely receive array updates.
products.updateOne({}, { $addToSet: { nullable: "x" } });
// @ts-expect-error Tuple positions and length cannot be preserved by arbitrary pushes.
products.updateOne({}, { $push: { tuple: "x" } });
// @ts-expect-error An array union cannot safely accept a value from an arbitrary variant.
products.updateOne({}, { $push: { choice: "x" } });
// @ts-expect-error Only $each is supported as a push modifier.
products.updateOne({}, { $push: { tags: { $each: ["a"], $slice: 2 } } });
// @ts-expect-error Positional paths are unsupported.
products.updateOne({}, { $push: { "items.$.sku": "a" } });
declare const noArrays: SafeUpdate<{ name: string }>;
// @ts-expect-error No array fields means no array operands.
const invalidNoArrays: typeof noArrays = { $push: { name: "x" } };
const emptyNoArrays: typeof noArrays = { $push: {}, $addToSet: {}, $pullAll: {} };
declare const customId: SafeUpdate<{ _id: string[]; tags: string[] }>;
// @ts-expect-error _id is immutable even if its declared type is an array.
const immutableId: typeof customId = { $push: { _id: "x" } };
