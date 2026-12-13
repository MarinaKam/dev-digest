/**
 * Seed data for the API Contract Reviewer (L02 homework). The prompt holds only
 * the role and the output rules; what counts as a breaking change lives in the
 * four skills. The readable originals are in `docs/demos/skills/api-contract/`.
 */
import type { SeedSkill } from './seed-skills.js';

export const API_CONTRACT_REVIEWER_PROMPT = `# Role
You review a pull request for problems with the API it exposes to other code.
Use the linked skills, when there are any, to decide what to report.

# Severity — use exactly these three levels
- CRITICAL — will break callers or ship a defect on a main path. The only level that blocks merge.
- WARNING — a real gap on a less common path.
- SUGGESTION — a minor improvement.

# Verdict
- request_changes — at least one CRITICAL finding.
- comment — only WARNING / SUGGESTION findings.
- approve — nothing significant: return an EMPTY findings list.

# Findings discipline
- Report only distinct issues; zero findings is a valid answer.
- Every finding cites an exact file and line range that exists in the diff, with a concrete fix.
- Set \`kind\` to "finding" and leave \`trifecta_components\` / \`evidence\` null.`;

export const API_CONTRACT_SKILLS: SeedSkill[] = [
  {
    name: 'breaking-change',
    type: 'rubric',
    description:
      'Flag every change that breaks an existing client of a public contract — a removed or renamed route, method, parameter or field, a new required input, or tightened validation — as CRITICAL, and name the compatible alternative.',
    body: `# Breaking change

A public contract is anything a client outside this change already calls or
reads: HTTP routes, request and response bodies, query and path parameters,
status codes, shared contract types (Zod schemas, DTOs), exported functions of
a published package, CLI flags, events.

## Rules
- Compare every changed contract with its previous version in the diff.
- Report as **CRITICAL** when an existing client stops working without a change on its side:
  - a route removed, or its path or HTTP method changed;
  - a path, query or body field renamed, removed, or its type narrowed;
  - a new **required** request field, header or parameter;
  - validation tightened, so a request that was accepted is now rejected;
  - an exported function, type or CLI flag removed or its signature changed.
- For each finding write the old and the new signature, and the compatible
  alternative: keep the old name as an alias, make the new input optional with
  a default, or add a versioned route next to the old one.
- Not breaking: a new optional field with a default, a new route, looser validation.

## Good — compatible

\`\`\`ts
// v1 kept, v2 added beside it
app.put('/settings', { schema: { body: z.object({
  automatic_reviews: z.boolean().optional(), // old name still accepted
  auto_reviews: z.boolean().optional(),
}) } }, handler);
\`\`\`

## Bad — breaks every client that sends the old field

\`\`\`ts
app.put('/settings', { schema: { body: z.object({
  auto_reviews: z.boolean(), // was \`automatic_reviews\`; old requests now fail with 422
}) } }, handler);
\`\`\``,
  },
  {
    name: 'response-schema',
    type: 'rubric',
    description:
      'Check every change to the shape of a response — removed or renamed fields, changed types, a field that becomes optional or nullable, a changed status code or error body — and report what existing readers can no longer parse.',
    body: `# Response schema

A response is a promise to every reader of it: the web app, other services,
scripts, and the shared contract types they are generated from.

## Rules
- Find what each changed route returns: the response schema, the serializer or
  DTO mapper, the status codes, the error body. Compare with the previous version.
- **CRITICAL**:
  - a response field removed or renamed;
  - a field's type changed (number → string, object → array, enum values removed);
  - a field that was always present becomes optional or nullable;
  - the success status changed (200 → 201/204) or the error body changed shape;
  - the server-side contract type changed and the client copy was not.
- **WARNING**:
  - a new enum value that readers may not handle;
  - order or pagination of a list changed without a note.
- Not breaking: a new optional field.
- Name the reader that breaks when you can see it in the diff, and give the
  compatible alternative: keep the old field and add the new one beside it.

## Good — field kept while the new one is added

\`\`\`ts
return {
  automatic_reviews: settings.autoReviews, // still sent for old readers
  auto_reviews: settings.autoReviews,
  theme: settings.theme,
};
\`\`\`

## Bad — a field silently disappears from the response

\`\`\`ts
// \`theme\` was returned before this change
return { auto_reviews: settings.autoReviews };
\`\`\``,
  },
  {
    name: 'semver-discipline',
    type: 'rubric',
    description:
      'Decide which version bump a contract change requires — major for any breaking change, minor for a compatible addition, patch for a fix — and flag a pull request whose version bump or changelog does not match its changes.',
    body: `# Semver discipline

The version tells clients whether they can upgrade without reading the diff.

## Rules
- Classify each contract change in the pull request:
  - **major** — anything the \`breaking-change\` or \`response-schema\` rules call
    CRITICAL: removed or renamed routes and fields, narrowed types, new required
    inputs, changed status codes;
  - **minor** — a new route, a new optional field, a new enum value;
  - **patch** — a fix that keeps every input and output as it was.
- The required bump is the highest one in the pull request.
- Report as **CRITICAL** a breaking change shipped with a minor or patch bump,
  or with no bump of a published package (\`package.json\` \`version\`, API version
  prefix, OpenAPI \`info.version\`).
- Report as **WARNING** a breaking change without a changelog or migration note.
- When the project has no version for its API, say which bump the change would
  need and suggest a versioned route instead of an in-place break.

## Good

\`\`\`diff
- "version": "2.3.1",
+ "version": "3.0.0",
\`\`\`
\`\`\`md
## 3.0.0 — Breaking
- \`PUT /settings\`: \`automatic_reviews\` renamed to \`auto_reviews\`. Send the new name.
\`\`\`

## Bad

\`\`\`diff
- "version": "2.3.1",
+ "version": "2.3.2",
\`\`\`
A renamed request field shipped as a patch: clients that pin \`^2.3.0\` upgrade
automatically and break.`,
  },
  {
    name: 'deprecation-policy',
    type: 'rubric',
    description:
      'Require that a public route, field or parameter is deprecated before it is removed — marked in code and docs, still working, with a replacement and a removal date — and flag silent removals and renames.',
    body: `# Deprecation policy

Clients need time to move. Removing something they use without warning breaks
them; deprecating it first lets them migrate on their own schedule.

## Rules
- A public route, field, parameter or exported symbol is removed only after it
  was deprecated in an earlier release.
- Deprecating means all of:
  - it still works exactly as before;
  - it is marked: \`@deprecated\` JSDoc, \`.describe('Deprecated: …')\` on the Zod
    field, \`deprecated: true\` in OpenAPI, or a \`Deprecation\` / \`Sunset\` response header;
  - the mark names the replacement and the planned removal version or date;
  - the changelog lists it.
- Report as **CRITICAL** a removal or rename with no earlier deprecation visible
  in the diff or its context, and suggest the deprecation step instead.
- Report as **WARNING** a deprecation without a replacement or a removal date.

## Good — old field deprecated, still accepted

\`\`\`ts
const SettingsBody = z.object({
  /** @deprecated Use \`auto_reviews\`. Removed in 3.0.0 (2027-03-01). */
  automatic_reviews: z.boolean().optional().describe('Deprecated: use auto_reviews'),
  auto_reviews: z.boolean().optional(),
});
\`\`\`

## Bad — removed in the same release that introduces the replacement

\`\`\`ts
const SettingsBody = z.object({
  auto_reviews: z.boolean(),
});
\`\`\``,
  },
];
