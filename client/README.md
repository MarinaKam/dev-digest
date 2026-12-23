# `@devdigest/web` — the studio (Next.js 15)
<!-- updated from: client/src/app/repos/[repoId]/onboarding/, client/src/lib/hooks/onboarding.ts, client/src/vendor/ui/nav.ts, client/src/components/app-shell/AppShell/helpers.ts -->

The DevDigest UI: import repos, browse pull requests, run and read AI reviews,
and author agents. App Router + React Server/Client components, data via
**TanStack Query** hooks over the Fastify API. (This is the starter surface;
later milestones add the Skills, Memory, Eval, Blast/Brief, multi-agent, CI, and
dashboard screens.)

- **Stack:** Next.js 15 (App Router), React 19, TanStack Query, `next-intl`
  (messages in `messages/<locale>/*.json`), `recharts`, `mermaid`,
  `react-markdown`. UI primitives are vendored under `src/vendor/ui`
  (`@devdigest/ui`) and shared Zod contracts under `src/vendor/shared`
  (`@devdigest/shared`).
- **API base:** `NEXT_PUBLIC_API_BASE` (default `http://localhost:3001`), used by
  `src/lib/api.ts`. Every data hook lives in `src/lib/hooks/<domain>.ts`
  (`repos`, `pulls`, `reviews`, `agents`, `skills`, `conventions`, `settings`,
  `trace`, `context`, `repo-intel`, `onboarding`), next to the query keys of that domain.
- **Run:** `pnpm dev` (`:3000`). **Test:** `pnpm test` (vitest + jsdom, fetch
  mocked — no API needed). **Typecheck:** `pnpm typecheck`. **Lint:** `pnpm lint`.

`/agent-performance` is the Global dashboard. It and `/agents/:id?tab=stats`
share resolved UTC `from`/`to` URL bounds. `useAgentPerformance`, `useAgentStats`,
and `usePerformanceRuns` in `lib/hooks/agent-performance.ts` read stored aggregates
and paged history; they never start reviews or synchronize CI. Missing data is
explicit and recorded costs are not represented as reconciled billing.

## UI route map

Routes (`src/app/**/page.tsx`) and the API surface each leans on (via
`src/lib/hooks/*` → `src/lib/api.ts`):

```mermaid
flowchart TD
  ROOT["/"] -->|"useRepos → GET /repos"| PULLS["/repos/:repoId/pulls<br/>PR list"]
  ONB["/onboarding<br/>add repo"] -->|"POST /repos"| API[("Fastify API")]
  PULLS --> PR["/pulls/:number<br/>review detail<br/>(overview · diff · findings)"]

  CTX["/repos/:repoId/context<br/>Project Context<br/>(documents · preview · edit)"]
  TOUR["/repos/:repoId/onboarding<br/>Onboarding Tour"]
  AGENTS["/agents"] --> AGENT["/agents/:id<br/>editor (config)"]
  EVALS["/eval<br/>Eval Dashboard"] --> EVALAGENT["/eval/:agentId<br/>trend per agent"]
  SKILLS["/skills<br/>skill list + editor"]
  CONV["/conventions<br/>extractor (active repo)"]
  SETTINGS["/settings/:section<br/>API keys · models"]

  PULLS -->|"GET /repos/:id/pulls · /repos/:id/index-state"| API
  PR -->|"GET /pulls/:id · /reviews · /pulls/:id/comments<br/>POST /pulls/:id/review · /findings/:id/(accept|dismiss)"| API
  CTX -->|"GET /repos/:id/context · /context/file<br/>PUT /repos/:id/context/file"| API
  TOUR -->|"GET /repos/:id/onboarding (polled while generating)<br/>POST /repos/:id/onboarding/generate"| API
  AGENTS -->|"/agents · /agents/:id"| API
  EVALS -->|"GET /eval/dashboard"| API
  EVALAGENT -->|"GET /eval/dashboard · /agents/:id/eval-cases · /agents/:id/eval-runs"| API
  AGENT -->|"Evals tab: /agents/:id/eval-cases · /agents/:id/eval-runs · /agents/:id/eval-case-trials · /eval/case-trials/:id · /eval/runs/:id · /findings/:id/eval-case-draft"| API
  SKILLS -->|"/skills · /skills/import/preview · /skills/import/url/preview"| API
  CONV -->|"/repos/:id/conventions · /extract · /skill"| API
  CONV -->|"Create skill"| SKILLS
  SETTINGS -->|"/settings · /providers"| API
```

`/eval` (`useEvalDashboard`) and `/eval/:agentId` show the latest run and the
trend of each agent. The Evals tab of `/agents/:id` (`?tab=evals`, `EvalsTab`)
lists the cases, starts a run ("Run all evals", next to "New eval case"; the same
button sits above the runs on `/eval/:agentId`), links to "View full dashboard" and opens a run or a comparison of two. All
server state is in `src/lib/hooks/evals.ts` (`useEvalCases`, `useEvalRuns`,
`useEvalRun`, `useEvalDashboard`, `useEvalCaseDraft`, `useStartEvalCaseTrial`,
`useEvalCaseTrial`, the case and run mutations); a list polls every 2 s while a run is `running`. The runs live in
the API process, so a server restart turns a running run into `failed`. The case dialog
has "Run case": a test run of the unsaved case, polled every 2 s while it runs; a save
sends its `trial_id` only when it has finished and the content is unchanged.

`/repos/:repoId/onboarding` is the Onboarding Tour of a repo (`useOnboarding`,
`useGenerateOnboarding` in `src/lib/hooks/onboarding.ts`); it is not the add-repo
page `/onboarding`. The view is polled every 2 s while the server says
`generating`. Its texts are in `messages/en/onboardingTour.json`;
`messages/en/onboarding.json` belongs to the add-repo page. The sidebar item
`onboarding-tour` is active only on `/repos/<id>/onboarding`
(`activeKeyFor` in `AppShell/helpers.ts`).

`/conventions` has no repo id in its URL (as in the design): it works on the
active repo of `src/lib/repo-context.tsx` (the repo last opened by URL or picked
in the switcher), and switching the repo there stays on the page.

Cross-cutting chrome lives in `src/components/app-shell` (nav, breadcrumbs,
`g`-then-key shortcuts). Every `page.tsx` is a thin entry that renders one view
(`_components/<Name>View`); feature logic sits in colocated
`_components/<Name>/` folders. `src/app/error.tsx`, `global-error.tsx` and
`not-found.tsx` are the only error and not-found files: one set for the whole
app.

## Testing

Component/interaction tests (`*.test.tsx`) run under vitest + jsdom with `fetch`
mocked, so they need neither the API nor a browser. The real browser journeys
(client + API + seeded DB) are covered by the deterministic agent-browser suite
in [`../e2e`](../e2e/README.md) and the `e2e-web.yml` workflow. See
[`../TESTING.md`](../TESTING.md).
