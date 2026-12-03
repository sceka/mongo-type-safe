import { createHash } from "node:crypto";
import { BSON, ObjectId } from "mongodb";
import { z } from "zod";
import type { SortField } from "./sort";

export type CursorScalar = string | number | Date | ObjectId;
const MAX_CURSOR_LENGTH = 16384;

const encodedScalar = z.union([
	z.tuple([z.literal("string"), z.string()]),
	z.tuple([z.literal("number"), z.number().finite()]),
	z.tuple([z.literal("date"), z.string()]),
	z.tuple([z.literal("objectId"), z.string().regex(/^[0-9a-f]{24}$/)])
]);
const cursorPayload = z.object({
	v: z.literal(1),
	scope: z.string().regex(/^[0-9a-f]{64}$/),
	values: z.array(encodedScalar).min(1).max(8)
}).strict();

export function cursorScope(namespace: string, filter: unknown, fields: readonly SortField[]): string {
	const context = BSON.EJSON.stringify({ namespace, filter,
		sort: fields.map(field => [field.path, field.direction, field.kind]) }, { relaxed: false });
	return createHash("sha256").update(context).digest("hex");
}

export async function validateScalar(value: unknown, field: SortField): Promise<CursorScalar> {
	const matches = field.kind === "string" ? typeof value === "string"
		: field.kind === "number" ? typeof value === "number" && Number.isFinite(value)
		: field.kind === "date" ? value instanceof Date && Number.isFinite(value.getTime())
		: value instanceof ObjectId;
	if (!matches) throw new Error(`Invalid pagination value for "${field.path}": expected ${field.kind}`);
	if (field.schema && !(await field.schema.safeParseAsync(value)).success) {
		throw new Error(`Invalid pagination value for "${field.path}": does not match the schema`);
	}
	return value as CursorScalar;
}

export function encodeCursor(scope: string, values: readonly CursorScalar[]): string {
	const encoded = values.map(value => value instanceof ObjectId ? ["objectId", value.toHexString()]
		: value instanceof Date ? ["date", value.toISOString()] : [typeof value, value]);
	const token = Buffer.from(JSON.stringify({ v: 1, scope, values: encoded })).toString("base64url");
	if (token.length > MAX_CURSOR_LENGTH) throw new Error("Pagination cursor exceeds 16 KiB; use smaller sort keys");
	return token;
}

export async function decodeCursor(token: string, scope: string, fields: readonly SortField[]): Promise<CursorScalar[]> {
	if (token.length > MAX_CURSOR_LENGTH || !/^[A-Za-z0-9_-]+$/.test(token)) {
		throw new Error("Invalid pagination cursor: expected a base64url token up to 16 KiB");
	}
	let payload: z.infer<typeof cursorPayload>;
	try {
		const decoded = Buffer.from(token, "base64url");
		if (decoded.toString("base64url") !== token) throw new Error("Noncanonical encoding");
		payload = cursorPayload.parse(JSON.parse(decoded.toString("utf8")));
	} catch {
		throw new Error("Invalid pagination cursor: malformed payload");
	}
	if (payload.scope !== scope || payload.values.length !== fields.length) {
		throw new Error("Invalid pagination cursor: collection, filter or sort does not match");
	}
	const values: CursorScalar[] = [];
	for (let index = 0; index < fields.length; index++) {
		const [kind, raw] = payload.values[index];
		if (kind !== fields[index].kind) throw new Error("Invalid pagination cursor: incompatible value type");
		let value: unknown = raw;
		if (kind === "objectId") value = new ObjectId(raw as string);
		if (kind === "date") {
			const date = new Date(raw as string);
			if (!Number.isFinite(date.getTime()) || date.toISOString() !== raw) {
				throw new Error("Invalid pagination cursor: invalid date");
			}
			value = date;
		}
		values.push(await validateScalar(value, fields[index]));
	}
	return values;
}
