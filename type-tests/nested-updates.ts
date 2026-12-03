import { Collection, ObjectId } from "mongodb";
import { z } from "zod";
import { createSafeCollection, type SafeUpdate, type UpdateFieldPath } from "../src";

const schema = z.object({
	_id: z.instanceof(ObjectId),
	name: z.string(),
	profile: z.object({ address: z.object({ city: z.string(), postcode: z.string().optional() }),
		nickname: z.string().nullable(), bio: z.string().optional() }).optional(),
	stats: z.object({ views: z.number(), bonus: z.number().optional(), nullable: z.number().nullable(),
		createdAt: z.date() }),
	flags: z.object({ enabled: z.boolean().default(true) }),
	tags: z.array(z.string()),
	metadata: z.record(z.string()),
	choice: z.union([z.object({ value: z.string() }), z.object({ value: z.number() })])
});
type User = z.infer<typeof schema>;
declare const collection: Collection<User>;
const users = createSafeCollection(collection, schema);

const update: SafeUpdate<User> = {
	$set: { "profile.address.city": "Budva" },
	$inc: { "stats.views": 1 },
	$unset: { "profile.bio": "" }
};
users.updateOne({ name: "Marko" }, update);
users.updateMany({}, { $inc: { "stats.bonus": -1 } });
users.findOneAndUpdate({}, { $unset: { profile: true, "profile.address.postcode": 1 } });
users.updateOne({}, { $set: { profile: { address: { city: "Bar" }, nickname: null }, tags: ["ts"] } });
users.updateOne({}, { $set: { "stats.nullable": null, metadata: { source: "npm" } } });
users.updateOne({}, { $min: { "stats.createdAt": new Date(), "profile.address.city": "Bar" } });
users.updateOne({}, { $max: { "stats.views": 100 } });
users.updateOne({}, { $setOnInsert: { _id: new ObjectId(), "profile.address.city": "Bar" } }, { upsert: true });
users.updateOne({}, { $set: { choice: { value: "hello" } } });

const path: UpdateFieldPath<User> = "profile.address.city";
users.updateOne({}, { $set: { [path]: "Bar" } });

// @ts-expect-error Unknown update path.
users.updateOne({}, { $set: { "profile.address.citty": "Bar" } });
// @ts-expect-error Setter values must match the field.
users.updateMany({}, { $set: { "profile.address.city": 42 } });
// @ts-expect-error Full embedded object replacement requires required fields.
users.updateOne({}, { $set: { "profile.address": { postcode: "85000" } } });
// @ts-expect-error Increment applies only to numeric fields.
users.updateOne({}, { $inc: { "profile.address.city": 1 } });
// @ts-expect-error The increment operand must be numeric.
users.findOneAndUpdate({}, { $inc: { "stats.views": "one" } });
// @ts-expect-error Nullable numbers cannot safely be incremented.
users.updateOne({}, { $inc: { "stats.nullable": 1 } });
// @ts-expect-error Required fields cannot be removed.
users.updateOne({}, { $unset: { name: "" } });
// @ts-expect-error An optional ancestor does not make a required leaf optional.
users.updateOne({}, { $unset: { "profile.address.city": "" } });
// @ts-expect-error Nullable is different from optional.
users.updateOne({}, { $unset: { "profile.nickname": "" } });
// @ts-expect-error Defaulted output fields are required in storage.
users.updateOne({}, { $unset: { "flags.enabled": "" } });
// @ts-expect-error Unknown unset fields must not inherit the driver's string index signature.
users.updateOne({}, { $unset: { "profile.nope": "" } });
// @ts-expect-error Only conventional unset markers are accepted.
users.updateOne({}, { $unset: { "profile.bio": false } });
// @ts-expect-error _id is immutable outside $setOnInsert.
users.updateOne({}, { $set: { _id: new ObjectId() } });
// @ts-expect-error _id cannot be unset.
users.updateOne({}, { $unset: { _id: "" } });
// @ts-expect-error Array-element updates are outside the supported path subset.
users.updateOne({}, { $set: { "tags.0": "ts" } });
// @ts-expect-error Dynamic record keys are outside the supported path subset.
users.updateOne({}, { $set: { "metadata.source": "npm" } });
// @ts-expect-error Union variants must be replaced as a whole.
users.updateOne({}, { $set: { "choice.value": "hello" } });
// @ts-expect-error Existing $min also checks operand types.
users.updateOne({}, { $min: { "stats.views": "one" } });
// @ts-expect-error Existing $setOnInsert also checks nested operand types.
users.updateOne({}, { $setOnInsert: { "profile.address.city": 1 } });
// @ts-expect-error Unsupported operators are rejected.
users.updateOne({}, { $rename: { name: "label" } });

declare const textOnly: SafeUpdate<{ name: string }>;
// @ts-expect-error A schema with no numeric fields must not allow arbitrary increments.
const invalidIncrement: typeof textOnly = { $inc: { name: 1 } };
// @ts-expect-error A schema with no optional fields must not allow arbitrary unsets.
const invalidUnset: typeof textOnly = { $unset: { name: "" } };
const emptyOperands: typeof textOnly = { $inc: {}, $unset: {} };

const loose = createSafeCollection(collection, schema, { strict: false });
// @ts-expect-error The runtime opt-out keeps compile-time update checking.
loose.updateOne({}, { $inc: { "profile.address.city": 1 } });
