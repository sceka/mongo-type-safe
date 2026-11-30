import { Collection, ObjectId } from "mongodb";
import { z } from "zod";
import { createSafeCollection, FieldPath, PathValue, TypedFilter } from "../src";

const schema = z.object({
	_id: z.instanceof(ObjectId),
	profile: z.object({
		address: z.object({ city: z.string(), postcode: z.string().optional() }),
		active: z.boolean(), nickname: z.string().nullable()
	}).nullable().optional(),
	stats: z.object({ views: z.number(), createdAt: z.date() }),
	tags: z.array(z.string()),
	contacts: z.array(z.object({ email: z.string() })),
	metadata: z.record(z.string()),
	preferences: z.union([
		z.object({ value: z.enum(["light", "dark"]) }),
		z.object({ value: z.number() })
	])
});
type User = z.infer<typeof schema>;
declare const rawCollection: Collection<User>;
const users = createSafeCollection(rawCollection, schema);

users.find({ "profile.address.city": "Bar" });
users.findOne({ "stats.views": { $gte: 10 }, "profile.nickname": null });
users.updateOne({ "profile.address.city": { $regex: /^B/ } }, { $set: { tags: [] } });
users.updateMany({ "stats.views": { $in: [1, 2] } }, { $set: { tags: [] } });
users.findOneAndUpdate({ "profile.active": true }, { $set: { tags: [] } });
users.deleteOne({ "profile.address.postcode": { $exists: false } });
users.deleteMany({ $nor: [{ "stats.views": { $not: { $gte: 10 } } }] });
users.findOneAndDelete({ "stats.createdAt": { $lt: new Date() } });
users.countDocuments({ $and: [{ "profile.active": true }, { "stats.views": 10 }] });
users.distinct("tags", { "profile.address.city": "Bar" });
users.find({ "preferences.value": { $in: ["light", "dark", 1] } });
users.find({ _id: new ObjectId() });
users.find({ profile: { address: { city: "Bar" }, active: true, nickname: null } });

const path: FieldPath<User> = "profile.address.city";
const city: PathValue<User, typeof path> = "Bar";
const filter: TypedFilter<User> = { [path]: city };
users.find(filter);

// @ts-expect-error Unknown nested field.
users.find({ "profile.address.citty": "Bar" });
// @ts-expect-error A city is a string.
users.find({ "profile.address.city": 42 });
// @ts-expect-error Optional/nullable ancestors do not make the city nullable.
users.findOne({ "profile.address.city": null });
// @ts-expect-error Numeric comparison requires a number.
users.updateOne({ "stats.views": { $gte: "ten" } }, { $set: { tags: [] } });
// @ts-expect-error Numeric fields cannot use regex.
users.deleteOne({ "stats.views": { $regex: /ten/ } });
// @ts-expect-error Boolean fields cannot use ordering operators.
users.deleteMany({ "profile.active": { $gt: true } });
// @ts-expect-error All membership operands must match the field type.
users.countDocuments({ "stats.views": { $in: [1, "two"] } });
// @ts-expect-error Logical branches retain nested value checking.
users.findOneAndDelete({ $or: [{ "profile.address.city": 123 }] });
// @ts-expect-error No arbitrary keys inside logical branches.
users.find({ $nor: [{ "profile.nope": true }] });
// @ts-expect-error $not is a field operator, not a top-level logical operator.
users.find({ $not: { "stats.views": 1 } });
// @ts-expect-error Unknown field operator.
users.find({ "stats.views": { $bogus: 1 } });
// @ts-expect-error $exists takes a boolean.
users.find({ "profile.nickname": { $exists: "yes" } });
// @ts-expect-error Date internals are not document fields.
users.find({ "stats.createdAt.getTime": 1 });
// @ts-expect-error BSON internals are not document fields.
users.find({ "_id.id": new Uint8Array() });
// @ts-expect-error Array-index paths are outside this feature's scope.
users.find({ "tags.0": "typescript" });
// @ts-expect-error Array-element paths are outside this feature's scope.
users.find({ "contacts.email": "marko@example.com" });
// @ts-expect-error Open dictionary keys are not statically known fields.
users.find({ "metadata.source": "npm" });
// @ts-expect-error A complete embedded document is required for direct equality.
users.find({ profile: { active: true } });

type Node = { value: number; child?: Node };
const lastPath: FieldPath<Node> = "child.child.child.child.child.child.child.value";
// @ts-expect-error A ninth segment exceeds the shared path limit.
const tooDeep: FieldPath<Node> = "child.child.child.child.child.child.child.child.value";

const looseUsers = createSafeCollection(rawCollection, schema, { strict: false });
// @ts-expect-error Disabling runtime validation does not disable TypeScript checking.
looseUsers.find({ "profile.address.city": 123 });

// @ts-expect-error A null-only field does not support string operators.
const invalidNullFilter: TypedFilter<{ empty: null }> = { empty: { $regex: /anything/ } };

declare const replacement: User;
users.replaceOne({ "profile.address.city": "Bar" }, replacement);
users.findOneAndReplace({ "profile.address.city": "Bar" }, replacement);
// @ts-expect-error Replacement operations also use typed filters.
users.replaceOne({ "profile.address.city": 42 }, replacement);
// @ts-expect-error Replacement operations also use typed filters.
users.findOneAndReplace({ "profile.address.city": 42 }, replacement);
