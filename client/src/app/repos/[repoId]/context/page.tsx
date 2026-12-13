import { ProjectContextView } from "./_components/ProjectContextView";

/* Route: /repos/:repoId/context (Project Context). Thin route entry — the
   document list and the viewer are colocated under _components. */
export default function ProjectContextPage() {
  return <ProjectContextView />;
}
