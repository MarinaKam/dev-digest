import type { CiExport, CiRefreshResult, CiExportInput, CiFile, CiInstallation, CiRun } from '@devdigest/shared';
import type { Container } from '../../platform/container.js';
import { BadRequestError, ConflictError, NotFoundError } from '../../platform/errors.js';
import { readRunnerBundle } from './bundle.js';
import { GHA_WORKFLOW_PATH } from './constants.js';
import { buildAgentManifestYaml } from './manifest.js';
import { slugFromName } from './slug.js';
import { buildWorkflow, validateWorkflow } from './workflow.js';
import { bundleRevision, fingerprint, installationDto, parseRepo } from './helpers.js';
import { refreshCiRuns } from './ingest.js';

export class CiService {
  constructor(private readonly container: Container) {}

  async exportCi(workspaceId: string, agentId: string, input: CiExportInput): Promise<CiExport> {
    if (input.target !== 'gha') throw new BadRequestError('Only GitHub Actions is available. Other targets are coming soon.');
    parseRepo(input.repo);
    const agent = await this.container.agentsRepo.getById(workspaceId, agentId);
    if (!agent) throw new NotFoundError('Agent not found');
    if (agent.provider !== 'openrouter') throw new BadRequestError('Select an OpenRouter model and save the agent before exporting to CI.');
    const skills = await this.container.agentsRepo.promptSkills(workspaceId, agentId);
    const used = new Set<string>();
    const skillFiles = skills.map((skill) => {
      const slug = slugFromName(skill.name, used); used.add(slug);
      return { slug, path: `.devdigest/skills/${slug}.md`, contents: skill.body, editable: false };
    });
    const manifest = buildAgentManifestYaml({
      name: agent.name, provider: agent.provider, model: agent.model, system_prompt: agent.systemPrompt,
      strategy: agent.strategy, ci_fail_on: agent.ciFailOn,
    }, skillFiles.map((skill) => skill.slug));
    const workflow = validateWorkflow(buildWorkflow(input), input.workflow_override);
    const files: CiFile[] = [
      { path: `.devdigest/agents/${slugFromName(agent.name)}.yaml`, contents: manifest, editable: false },
      ...skillFiles.map(({ slug: _slug, ...file }) => file),
      { path: '.devdigest/memory.jsonl', contents: '', editable: false },
      ...readRunnerBundle(this.container.runnerBundle),
      { path: GHA_WORKFLOW_PATH, contents: workflow, editable: true },
    ];
    const workflowVersion = fingerprint(files).slice(0, 16);
    files.push({ path: '.devdigest/installation.json', editable: false, contents: `${JSON.stringify({
      agent_id: agentId, agent_name: agent.name, ci_fail_on: agent.ciFailOn, workflow_version: workflowVersion,
      paths: [...files.map((file) => file.path), '.devdigest/installation.json'],
    }, null, 2)}\n` });
    const revision = bundleRevision(files, input.repo);
    if (input.preview_revision && input.preview_revision !== revision) throw new ConflictError('The export changed. Regenerate Preview before installing.');
    if (input.action === 'files') return { installation: null, files, pr_url: null, preview_revision: revision };
    if (!input.preview_revision) throw new ConflictError('Preview these files before installing.');
    const github = await this.container.ciGithub();
    const repo = parseRepo(input.repo);
    const identity = await github.repository(repo);
    const installations = await this.container.ciRepo.list(workspaceId);
    const existing = installations.find((item) => item.repositoryId === identity.id);
    if (existing && existing.agentId !== agentId) throw new ConflictError('This repository already has a different CI agent.');
    const pr = await github.install(repo, { files, agentId });
    const installation = await this.container.ciRepo.save({
      workspaceId, repositoryId: identity.id, agentId, repo: identity.fullName, targetType: 'gha',
      status: 'pending', workflowVersion, prUrl: pr.url, prNumber: pr.number, ciFailOn: agent.ciFailOn,
    });
    return { installation: installationDto(installation), files, pr_url: pr.url, preview_revision: revision };
  }

  async installations(workspaceId: string, agentId?: string): Promise<CiInstallation[]> {
    if (agentId && !await this.container.agentsRepo.getById(workspaceId, agentId)) throw new NotFoundError('Agent not found');
    return (await this.container.ciRepo.list(workspaceId, agentId)).map(installationDto);
  }

  runs(workspaceId: string): Promise<CiRun[]> { return this.container.ciRepo.runs(workspaceId); }
  refresh(workspaceId: string, installationId: string): Promise<CiRefreshResult> {
    return refreshCiRuns(this.container, workspaceId, installationId);
  }
}
