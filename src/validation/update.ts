import type { AnyZodObject, TypeOf } from "zod";
import { updateOperators } from "../types/update";
import type { SafeUpdate, UpdateOperator } from "../types/update";
import { getUpdateFields } from "./update-fields";
import type { UpdateField } from "./update-fields";
import { parseArrayUpdate } from "./array-update";

function isRecord(value: unknown): value is Record<string, unknown> {
	if (value === null || typeof value !== "object" || Array.isArray(value)) return false;
	const prototype: unknown = Object.getPrototypeOf(value);
	return prototype === Object.prototype || prototype === null;
}

function fail(operator: string, path: string, reason: string): never {
	throw new Error(`Invalid ${operator} update at "${path}": ${reason}`);
}

function validateOperand(operator: UpdateOperator, path: string, value: unknown, field: UpdateField): unknown {
	if (operator === "$unset") {
		if (!field.optional) fail(operator, path, "required fields cannot be removed");
		if (value !== "" && value !== 1 && value !== true) fail(operator, path, 'expected "", 1 or true');
		return value;
	}
	if (value === undefined) fail(operator, path, "undefined is not a stored value; use $unset for optional fields");
	if (operator === "$push" || operator === "$addToSet" || operator === "$pullAll") {
		return parseArrayUpdate(operator, path, value, field.element);
	}
	if (operator === "$inc") {
		if (!field.numeric) fail(operator, path, "expected a non-nullable numeric field");
		if (typeof value !== "number" || !Number.isFinite(value)) fail(operator, path, "expected a finite number");
		// The operand is a delta, not a replacement value subject to the field's range.
		return value;
	}
	if ((operator === "$min" || operator === "$max") && !field.comparable) {
		fail(operator, path, "expected a non-nullable string, number or date field");
	}
	const parsed = field.schema.safeParse(value);
	if (!parsed.success) fail(operator, path, parsed.error.message);
	if (parsed.data === undefined) fail(operator, path, "schema produced undefined; use $unset instead");
	return parsed.data;
}

function validateConflicts(paths: readonly string[]): void {
	const seen = new Set<string>();
	for (const path of paths) {
		if (seen.has(path)) throw new Error(`Invalid update: conflicting operations on "${path}"`);
		seen.add(path);
	}
	for (const path of paths) {
		const segments = path.split(".");
		for (let depth = 1; depth < segments.length; depth++) {
			const ancestor = segments.slice(0, depth).join(".");
			if (seen.has(ancestor)) throw new Error(`Invalid update: conflicting paths "${ancestor}" and "${path}"`);
		}
	}
}

/** Validate and normalize an atomic update without mutating the caller's object. */
export function validateUpdate<TSchema extends AnyZodObject>(
	update: unknown,
	schema: TSchema
): SafeUpdate<TypeOf<TSchema>> {
	if (!isRecord(update) || Object.keys(update).length === 0) {
		throw new Error("Invalid update: expected a nonempty operator document");
	}
	const fields = getUpdateFields(schema);
	const normalized: Record<string, Record<string, unknown>> = Object.create(null);
	const paths: string[] = [];

	for (const [name, payload] of Object.entries(update)) {
		if (!updateOperators.includes(name as UpdateOperator)) throw new Error(`Invalid update operator: ${name}`);
		if (!isRecord(payload)) throw new Error(`Invalid ${name} update: expected a field document`);
		const operator = name as UpdateOperator;
		const values: Record<string, unknown> = Object.create(null);
		for (const [path, value] of Object.entries(payload)) {
			const field = fields.get(path);
			if (!field) fail(operator, path, "unknown or unsupported field path");
			if (operator !== "$setOnInsert" && (path === "_id" || path.startsWith("_id."))) {
				fail(operator, path, "_id is immutable");
			}
			values[path] = validateOperand(operator, path, value, field);
			paths.push(path);
		}
		normalized[operator] = values;
	}
	validateConflicts(paths);
	// Every key and value has been checked against the schema at this boundary.
	return normalized as SafeUpdate<TypeOf<TSchema>>;
}
