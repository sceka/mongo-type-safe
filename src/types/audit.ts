import type { ZodIssue } from "zod";
import type { TypedFilter } from "./filter";

export interface AuditOptions<T> {
	filter?: TypedFilter<T>;
	/** Maximum documents to inspect; omitted means all matching documents. */
	maxDocuments?: number;
	/** Maximum invalid-document samples retained in the report (0–1000; default 20). */
	sampleLimit?: number;
	/** Maximum Zod issues retained per sample (1–100; default 10). */
	issuesPerSample?: number;
	/** Documents requested per cursor batch (1–10000; default 100). */
	batchSize?: number;
	signal?: AbortSignal;
}

export type AuditIssue = Pick<ZodIssue, "code" | "path" | "message">;

export interface AuditSample {
	/** Raw identifier: documents being audited cannot be assumed to match the schema. */
	id: unknown;
	issues: AuditIssue[];
	issuesTruncated: boolean;
}

export interface AuditReport {
	scanned: number;
	valid: number;
	invalid: number;
	samples: AuditSample[];
	samplesTruncated: boolean;
	/** The configured document limit was reached; more documents may or may not exist. */
	limitReached: boolean;
}
