import { z } from "zod";
import { MAX_FIELD_PATH_DEPTH } from "../types/paths";

/** Unwrap containers without traversing arrays or opaque/custom values. */
export function unwrapSchema(schema: z.ZodTypeAny, { preserveNullable = false } = {}): z.ZodTypeAny {
	const visited = new Set<z.ZodTypeAny>();
	while (!visited.has(schema)) {
		visited.add(schema);
		if (schema instanceof z.ZodOptional || (!preserveNullable && schema instanceof z.ZodNullable) ||
			schema instanceof z.ZodBranded || schema instanceof z.ZodReadonly) {
			schema = schema.unwrap();
		} else if (schema instanceof z.ZodDefault) {
			schema = schema.removeDefault();
		} else if (schema instanceof z.ZodCatch) {
			schema = schema.removeCatch();
		} else if (schema instanceof z.ZodLazy) {
			schema = schema.schema;
		} else if (schema instanceof z.ZodEffects && schema._def.effect.type === "refinement") {
			// Refinements preserve the shape; transforms may produce a different object.
			schema = schema.innerType();
		} else {
			break;
		}
	}
	return schema;
}

function isFieldName(key: string): boolean {
	return key.length > 0 && !key.startsWith("$") && !key.includes(".") && !key.includes("\0");
}

/** Enumerate the same finite object paths exposed by FieldPath<T>. */
export function collectFieldSchemas(schema: z.AnyZodObject,
	{ traverseUnions = true } = {}): ReadonlyMap<string, z.ZodTypeAny> {
	const fields = new Map<string, z.ZodTypeAny>();

	function visit(current: z.ZodTypeAny, prefix: string, depth: number,
		ancestors = new Set<z.ZodTypeAny>()): void {
		if (depth >= MAX_FIELD_PATH_DEPTH) return;
		const base = unwrapSchema(current);
		if (ancestors.has(base)) return;
		const nextAncestors = new Set(ancestors).add(base);

		if (base instanceof z.ZodUnion || base instanceof z.ZodDiscriminatedUnion) {
			if (!traverseUnions) return;
			for (const option of base.options) visit(option, prefix, depth, nextAncestors);
			return;
		}
		if (!(base instanceof z.ZodObject)) return;

		for (const [key, field] of Object.entries(base.shape as z.ZodRawShape)) {
			if (!isFieldName(key)) continue;
			const path = prefix ? `${prefix}.${key}` : key;
			const existing = fields.get(path);
			fields.set(path, existing ? z.union([existing, field]) : field);
			// Reset ancestry at each field: recursive objects are bounded by path depth.
			visit(field, path, depth + 1);
		}
	}

	visit(schema, "", 0);
	return fields;
}
