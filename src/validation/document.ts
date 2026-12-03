import type { AnyZodObject, output } from "zod";
import { validateOrThrow } from "../util/validate";

/** Parse a new document, preserving an implicit MongoDB _id outside the application schema. */
export function parseDocument<TSchema extends AnyZodObject>(schema: TSchema, document: unknown): output<TSchema> {
	const declaresId = Object.prototype.hasOwnProperty.call(schema.shape, "_id");
	if (!declaresId && document !== null && typeof document === "object" && !Array.isArray(document) &&
		Object.prototype.hasOwnProperty.call(document, "_id")) {
		const { _id, ...fields } = document as Record<string, unknown>;
		return { ...validateOrThrow(schema, fields), _id };
	}
	return validateOrThrow(schema, document);
}
