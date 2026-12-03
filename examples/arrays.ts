import { connect, z } from "../src";

async function main() {
	const db = await connect(process.env.MONGODB_URI ?? "mongodb://127.0.0.1:27017/mongo_type_safe_arrays_example");
	try {
		const lists = db.collection("lists", z.object({
			name: z.string(),
			tags: z.array(z.string().trim().min(1)).default([]),
			items: z.array(z.object({ sku: z.string(), quantity: z.number().int().positive() })).default([]),
			settings: z.object({ favorites: z.array(z.number()).optional() }).default({})
		}));
		const { insertedId } = await lists.insertOne({ name: "Reading" });
		const filter = { _id: insertedId };
		await lists.updateOne(filter, { $push: { tags: " typescript " } });
		await lists.updateOne(filter, { $addToSet: { tags: { $each: ["typescript", "mongodb"] } } });
		await lists.updateOne(filter, { $pullAll: { tags: ["typescript"] } });
		await lists.updateOne(filter, { $push: { items: { sku: "book-a", quantity: 2 } } });
		await lists.updateOne(filter, { $addToSet: { "settings.favorites": 42 } });
		console.log(await lists.findById(insertedId));
	} finally {
		await db.close();
	}
}

main().catch(error => {
	console.error(error);
	process.exitCode = 1;
});
