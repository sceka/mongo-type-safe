import { z } from "zod";
import { MAX_FIELD_PATH_DEPTH } from "../types/paths";
import { unwrapSchema } from "../validation/schema-paths";
import { canOmitSchema, everySchemaVariant, isNumericSchema, isStringSchema } from "../validation/schema-types";

export type ScalarKind = "string" | "number" | "date" | "objectId";
export interface SortField {
	readonly path: string;
	readonly direction: 1 | -1;
	readonly kind: ScalarKind;
	readonly schema?: z.ZodTypeAny;
}

function resolveField(schema: z.AnyZodObject, path: string): z.ZodTypeAny {
	const segments = path.split(".");
	if (segments.length > MAX_FIELD_PATH_DEPTH) throw new Error(`Invalid pagination sort field: ${path}`);
	let current: z.ZodTypeAny = schema;
	for (const segment of segments) {
		if (canOmitSchema(current)) throw new Error(`Invalid pagination sort: optional ancestor of "${path}"`);
		const base = unwrapSchema(current, { preserveNullable: true });
		if (!(base instanceof z.ZodObject) || !segment || segment.startsWith("$") || segment.includes("\0") ||
			!Object.prototype.hasOwnProperty.call(base.shape, segment)) {
			throw new Error(`Invalid pagination sort field: ${path}`);
		}
		current = base.shape[segment];
	}
	if (canOmitSchema(current)) throw new Error(`Invalid pagination sort: optional field "${path}"`);
	return current;
}

function fieldKind(schema: z.ZodTypeAny, path: string): ScalarKind {
	const options = { ignoreNullable: false };
	if (everySchemaVariant(schema, isStringSchema, options)) return "string";
	if (everySchemaVariant(schema, isNumericSchema, options)) return "number";
	if (everySchemaVariant(schema, type => type instanceof z.ZodDate, options)) return "date";
	// z.instanceof(ObjectId) is an opaque Zod refinement. Validate actual values against it later.
	if (path === "_id" && unwrapSchema(schema, { preserveNullable: true }) instanceof z.ZodAny) return "objectId";
	throw new Error(`Invalid pagination sort: "${path}" must be a required string, number or date`);
}

export function resolveSort(schema: z.AnyZodObject, sort: unknown): SortField[] {
	if (sort === undefined) sort = { _id: 1 };
	if (sort === null || typeof sort !== "object" || Array.isArray(sort)) {
		throw new Error("Invalid pagination sort: expected a sort document");
	}
	const entries = Object.entries(sort);
	if (entries.length === 0 || entries.length > 8) throw new Error("Invalid pagination sort: expected 1 to 8 fields");
	if (entries.some(([path], index) => path === "_id" && index !== entries.length - 1)) {
		throw new Error("Invalid pagination sort: _id must be the last field");
	}
	if (!entries.some(([path]) => path === "_id")) entries.push(["_id", entries[entries.length - 1][1]]);
	if (entries.length > 8) throw new Error("Invalid pagination sort: at most 8 fields including _id");
	return entries.map(([path, direction]) => {
		if (direction !== 1 && direction !== -1) throw new Error(`Invalid pagination sort direction for "${path}"`);
		if (path === "_id" && !Object.prototype.hasOwnProperty.call(schema.shape, "_id")) {
			return { path, direction, kind: "objectId" };
		}
		const field = path === "_id" ? schema.shape._id as z.ZodTypeAny : resolveField(schema, path);
		return { path, direction, kind: fieldKind(field, path), schema: field };
	});
}
