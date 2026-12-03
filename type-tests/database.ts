import { MongoClient, ObjectId } from "mongodb";
import { z } from "zod";
import { connect, createSafeDb, type SafeCollection } from "../src";

const schema = z.object({ name: z.string(), views: z.number().default(0),
	age: z.string().transform(value => Number(value)), createdAt: z.date().default(() => new Date()) });
const client = new MongoClient("mongodb://localhost:27017/example");
const db = createSafeDb(client.db());
const users: SafeCollection<typeof schema> = db.collection("users", schema);
users.insertOne({ name: "Marko", age: "25" });
users.insertMany([{ name: "Ana", age: "20" }], { ordered: false });
users.replaceOne({ name: "Marko" }, { name: "Marko", age: "26" });
users.findOneAndReplace({ name: "Marko" }, { name: "Marko", age: "26" });
users.findOne({ _id: new ObjectId() });
users.find();
users.findMany();
const connected = connect("mongodb://localhost:27017/example", { clientOptions: { maxPoolSize: 5 } });
connected.then(async connection => { await connection.collection("users", schema).findMany(); await connection.close(); });
// @ts-expect-error Name remains required.
users.insertOne({ age: "25" });
// @ts-expect-error Insert types use the transform's input, not its output.
users.insertOne({ name: "Marko", age: 25 });
// @ts-expect-error Unknown fields are checked without explicit generics.
users.findMany({ missing: true });
// @ts-expect-error Filter values use stored output types.
users.findMany({ age: "25" });
// @ts-expect-error Implicit identifiers use ObjectId.
users.findOne({ _id: "custom" });
// @ts-expect-error Wrapping an existing Db does not own its client.
db.close();
// @ts-expect-error Driver options belong under clientOptions.
connect("mongodb://localhost:27017/example", { maxPoolSize: 5 });

async function resultTypes() {
	const one = await users.findOne();
	if (one !== null) {
		const oneId: ObjectId = one._id;
	}
	const list = await users.findMany();
	const age: number = list[0].age;
	const views: number = list[0].views;
	const date: Date = list[0].createdAt;
	const id: ObjectId = list[0]._id;
	// @ts-expect-error Read types use transformed output values.
	const inputAge: string = list[0].age;
}

const custom = db.collection("custom", z.object({ _id: z.string(), name: z.string() }));
custom.findOne({ _id: "custom" });
// @ts-expect-error A custom string identifier is required during insert.
custom.insertOne({ name: "Marko" });
