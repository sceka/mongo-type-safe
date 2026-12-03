import type { Collection } from "mongodb";
import { z } from "zod";
import { createSafeCollection, type AuditOptions, type AuditReport, type AuditIssue } from "../src";

const schema = z.object({ name: z.string(), profile: z.object({ city: z.string() }), views: z.number() });
type User = z.infer<typeof schema>;
declare const collection: Collection<User>;
const users = createSafeCollection(collection, schema);

const options: AuditOptions<User> = {
	filter: { "profile.city": { $in: ["Bar", "Budva"] }, views: { $gte: 10 } },
	maxDocuments: 1000, sampleLimit: 20, issuesPerSample: 5, batchSize: 100,
	signal: new AbortController().signal
};
const report: Promise<AuditReport> = users.audit(options);
users.audit();
users.audit({ sampleLimit: 0 });

declare const completed: AuditReport;
const scanned: number = completed.scanned;
const issue: AuditIssue = completed.samples[0].issues[0];
const path: (string | number)[] = issue.path;
// @ts-expect-error Identifiers of malformed documents cannot be assumed to match a schema.
const id: string = completed.samples[0].id;
// @ts-expect-error Unknown nested filter field.
users.audit({ filter: { "profile.citty": "Bar" } });
// @ts-expect-error Invalid nested filter value.
users.audit({ filter: { "profile.city": 123 } });
// @ts-expect-error Invalid comparison type.
users.audit({ filter: { views: { $gte: "ten" } } });
// @ts-expect-error Limits are numeric.
users.audit({ sampleLimit: "20" });
// @ts-expect-error An AbortController is not an AbortSignal.
users.audit({ signal: new AbortController() });
// @ts-expect-error Partial projection would invalidate a full-document audit.
users.audit({ projection: { name: 1 } });
