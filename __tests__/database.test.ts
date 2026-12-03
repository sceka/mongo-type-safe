import { MongoClient, ObjectId } from "mongodb";
import type { Db } from "mongodb";
import { connect, createSafeDb, z } from "../src";

const schema = z.object({ name: z.string(), views: z.number().default(0) });

function setup() {
	const driver = { insertOne: jest.fn(async (_document: unknown, _options: unknown) => ({ acknowledged: true, insertedId: new ObjectId() })) };
	const raw = { collection: jest.fn((_name: string) => driver) };
	return { driver, raw: raw as unknown as Db, getCollection: raw.collection };
}

test("wraps an existing Db with schema inference and preserves raw access", async () => {
	const { raw, driver, getCollection } = setup();
	const db = createSafeDb(raw);
	await db.collection("users", schema).insertOne({ name: "Marko" });
	expect(db.raw).toBe(raw);
	expect(getCollection).toHaveBeenCalledWith("users");
	expect(driver.insertOne).toHaveBeenCalledWith({ name: "Marko", views: 0 }, undefined);
	expect(db).not.toHaveProperty("close");
});

test("inherits runtime validation defaults and supports collection overrides", async () => {
	const { raw, driver } = setup();
	const invalid = { name: 123 } as unknown as z.input<typeof schema>;
	const db = createSafeDb(raw, { strict: false });
	await db.collection("loose", schema).insertOne(invalid);
	expect(driver.insertOne.mock.calls[0][0]).toBe(invalid);
	expect(() => db.collection("strict", schema, { strict: true }).insertOne(invalid)).toThrow();
	await createSafeDb(raw).collection("override", schema, { strict: false }).insertOne(invalid);
	expect(driver.insertOne).toHaveBeenCalledTimes(2);
});

test("an undefined override inherits the default instead of resetting it", async () => {
	const { raw, driver } = setup();
	const db = createSafeDb(raw, { strict: false });
	const invalid = { name: 123 } as unknown as z.input<typeof schema>;
	await db.collection("users", schema, { strict: undefined }).insertOne(invalid);
	expect(driver.insertOne.mock.calls[0][0]).toBe(invalid);
});

test("snapshots defaults and allows two schemas for the same collection", async () => {
	const { raw, driver } = setup();
	const options = { strict: false };
	const db = createSafeDb(raw, options);
	options.strict = true;
	await db.collection("users", schema).insertOne({ name: 123 } as unknown as z.input<typeof schema>);
	const other = z.object({ title: z.string() });
	await db.collection("users", other, { strict: true }).insertOne({ title: "Example" });
	expect(driver.insertOne.mock.calls[1][0]).toEqual({ title: "Example" });
});

test.each([null, [], { strict: "false" }])("rejects invalid database options %p", options => {
	const { raw } = setup();
	expect(() => createSafeDb(raw, options as never)).toThrow(/Invalid database/);
});

describe("connection ownership", () => {
	afterEach(() => { jest.restoreAllMocks(); });

	function mockClient() {
		const open = jest.spyOn(MongoClient.prototype, "connect").mockImplementation(function (this: MongoClient) {
			return Promise.resolve(this);
		});
		const close = jest.spyOn(MongoClient.prototype, "close").mockResolvedValue(undefined);
		return { open, close };
	}

	test("selects the URI database and closes only its own client", async () => {
		const { open, close } = mockClient();
		const db = await connect("mongodb://localhost:27017/example", { clientOptions: { maxPoolSize: 3 } });
		expect(db.raw.databaseName).toBe("example");
		expect(db.client).toBe(open.mock.contexts[0]);
		expect(db.client.options.maxPoolSize).toBe(3);
		expect(close).not.toHaveBeenCalled();
		await db.close();
		expect(close).toHaveBeenCalledTimes(1);
		expect(close.mock.contexts[0]).toBe(db.client);
	});

	test("allows a database-name override", async () => {
		mockClient();
		const db = await connect("mongodb://localhost:27017/from-uri", { databaseName: "override" });
		expect(db.raw.databaseName).toBe("override");
		await db.close();
	});

	test("cleans up when connecting fails and preserves that error", async () => {
		const { open, close } = mockClient();
		const failure = new Error("connection failed");
		open.mockRejectedValueOnce(failure);
		close.mockRejectedValueOnce(new Error("cleanup failed"));
		await expect(connect("mongodb://localhost:27017/example")).rejects.toBe(failure);
		expect(close).toHaveBeenCalledTimes(1);
	});

	test.each([{ databaseName: "" }, { databaseName: 123 }, { clientOptions: null }, { strict: "false" }])(
		"rejects invalid connection options before opening a connection: %p", async options => {
			const { open } = mockClient();
			await expect(connect("mongodb://localhost:27017/example", options as never)).rejects.toThrow(/Invalid database/);
			expect(open).not.toHaveBeenCalled();
		});
});
