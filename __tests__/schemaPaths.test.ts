import { z } from "zod";
import { MAX_FIELD_PATH_DEPTH } from "../src/types/paths";
import { collectFieldSchemas } from "../src/validation/schema-paths";
import { validateFilter } from "../src/util/validate";

describe("schema path traversal", () => {
	test.each([
		["optional", z.object({ city: z.string() }).optional()],
		["nullable", z.object({ city: z.string() }).nullable()],
		["default", z.object({ city: z.string() }).default({ city: "Bar" })],
		["catch", z.object({ city: z.string() }).catch({ city: "Bar" })],
		["branded", z.object({ city: z.string() }).brand("Address")],
		["readonly", z.object({ city: z.string() }).readonly()],
		["lazy", z.lazy(() => z.object({ city: z.string() }))],
		["refinement", z.object({ city: z.string() }).refine(value => value.city.length > 0)]
	])("traverses %s objects", (_name, address) => {
		const schema = z.object({ address });
		expect(() => validateFilter({ "address.city": "Bar" }, schema)).not.toThrow();
		expect(() => validateFilter({ "address.city": 42 }, schema)).toThrow();
	});

	test("classifies refined scalars and native enums without traversing their internals", () => {
		enum Rank { Low = 1, High = 2 }
		const schema = z.object({ stats: z.object({
			views: z.number().refine(value => value >= 0), rank: z.nativeEnum(Rank), empty: z.null()
		}) });
		expect(() => validateFilter({ "stats.views": { $gt: 10 }, "stats.rank": { $lte: Rank.High } }, schema))
			.not.toThrow();
		expect(() => validateFilter({ "stats.rank": { $regex: /High/ } }, schema)).toThrow();
		expect(() => validateFilter({ "stats.empty": { $regex: /anything/ } }, schema)).toThrow();
	});

	test("combines paths from discriminated union variants", () => {
		const schema = z.object({ contact: z.discriminatedUnion("kind", [
			z.object({ kind: z.literal("email"), value: z.string(), verified: z.boolean() }),
			z.object({ kind: z.literal("phone"), value: z.number(), country: z.string() })
		]) });
		expect(() => validateFilter({ "contact.value": { $in: ["hi", 123] } }, schema)).not.toThrow();
		expect(() => validateFilter({ "contact.verified": true }, schema)).not.toThrow();
		expect(() => validateFilter({ "contact.value": false }, schema)).toThrow();
	});

	test("bounds recursive schemas at eight path segments", () => {
		type Node = { value: number; child?: Node };
		const node: z.ZodType<Node> = z.lazy(() => z.object({ value: z.number(), child: node.optional() }));
		const schema = z.object({ root: node });
		const lastPath = ["root", ...Array(MAX_FIELD_PATH_DEPTH - 2).fill("child"), "value"].join(".");
		const beyondLimit = `root.child.${lastPath.slice("root.".length)}`;
		expect(collectFieldSchemas(schema).has(lastPath)).toBe(true);
		expect(() => validateFilter({ [lastPath]: 1 }, schema)).not.toThrow();
		expect(() => validateFilter({ [beyondLimit]: 1 }, schema)).toThrow();
	});

	test("excludes ambiguous field names", () => {
		const schema = z.object({ "": z.string(), "a.b": z.string(), $or: z.string(),
			"a\0b": z.string(), good: z.string() });
		expect([...collectFieldSchemas(schema).keys()]).toEqual(["good"]);
	});
});
