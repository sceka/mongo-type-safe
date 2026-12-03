import { ObjectId } from "mongodb";
import { connect, z, type Patch } from "../src";

async function checkHelpers() {
	const db = await connect("mongodb://localhost:27017/example");
	const users = db.collection("users", z.object({
		name: z.string(), views: z.number().default(0),
		profile: z.object({ city: z.string(), bio: z.string().optional() })
	}));
	const id = new ObjectId();
	const user = await users.findById(id);
	if (user) {
		const storedId: ObjectId = user._id;
		const views: number = user.views;
	}
	const patch: Patch<{ name: string; views: number }> = { name: "Marko" };
	await users.patchById(id, patch);
	await users.patchOne({ views: { $gte: 10 } }, { "profile.city": "Bar" }, { upsert: false });
	await users.deleteById(id, { hint: "_id_" });
	// @ts-expect-error Implicit identifiers require ObjectId, with no automatic string conversion.
	users.findById("65a123456789abcdef012345");
	// @ts-expect-error patchById requires the same identifier type as findById.
	users.patchById("wrong", { name: "Marko" });
	// @ts-expect-error deleteById requires the same identifier type as findById.
	users.deleteById(123);
	// @ts-expect-error Unknown nested paths are rejected.
	users.patchById(id, { "profile.country": "ME" });
	// @ts-expect-error Assignment values must match the stored field type.
	users.patchOne({}, { views: "10" });
	// @ts-expect-error Patches accept fields, not MongoDB operators.
	users.patchOne({}, { $inc: { views: 1 } });
	// @ts-expect-error Identifiers cannot be changed through a patch.
	users.patchById(id, { _id: new ObjectId() });
	// @ts-expect-error Destructive operations require an explicit filter and patch.
	users.patchOne();
	const custom = db.collection("custom", z.object({ _id: z.string(), name: z.string() }));
	await custom.findById("custom");
	await custom.patchById("custom", { name: "Marko" });
	await custom.deleteById("custom");
	// @ts-expect-error Custom string identifiers do not accept ObjectId.
	custom.findById(id);
	await db.close();
}
