import type { CiExportInput } from '@devdigest/shared';
import { BadRequestError } from '../../platform/errors.js';

export function buildWorkflow(input: Pick<CiExportInput, 'triggers' | 'post_as'>): string {
  const requested = new Set<string>(input.triggers);
  const triggers = ['opened', 'synchronize', 'reopened'].filter((event) => requested.has(event));
  return `name: DevDigest Review

on:
  pull_request:
    types: [${triggers.join(', ')}]
permissions:
  contents: read
  pull-requests: write
concurrency:
  group: devdigest-review-\${{ github.event.pull_request.number }}
  cancel-in-progress: true
jobs:
  review:
    name: DevDigest Review
    runs-on: ubuntu-latest
    timeout-minutes: 15
    if: github.event.pull_request.head.repo.full_name == github.repository
    steps:
      - name: Checkout trusted base
        uses: actions/checkout@11bd71901bbe5b1630ceea73d27597364c9af683
        with:
          ref: \${{ github.event.pull_request.base.sha }}
          persist-credentials: false
      - name: Check trusted runner
        id: trusted
        shell: bash
        run: |
          if test -f .devdigest/runner/index.js; then
            echo "ready=true" >> "$GITHUB_OUTPUT"
          else
            echo "::notice::Merge the DevDigest setup PR first; no trusted base runner is installed."
          fi
      - name: Setup Node.js
        uses: actions/setup-node@49933ea5288caeca8642d1e84afbd3f7d6820020
        with:
          node-version: '22'
      - name: Run DevDigest review
        if: steps.trusted.outputs.ready == 'true'
        env:
          OPENROUTER_API_KEY: \${{ secrets.OPENROUTER_API_KEY }}
          GITHUB_TOKEN: \${{ secrets.GITHUB_TOKEN }}
          GITHUB_REPOSITORY: \${{ github.repository }}
          PR_NUMBER: \${{ github.event.pull_request.number }}
          DEVDIGEST_POST_AS: ${input.post_as}
        run: node .devdigest/runner/index.js
      - name: Upload review result
        if: always() && steps.trusted.outputs.ready == 'true'
        uses: actions/upload-artifact@ea165f8d65b6e75b540449e92b4886f43607fa02
        with:
          name: devdigest-result
          path: devdigest-result.json
          if-no-files-found: warn
`;
}

/** Only the literal display name and leading comments may be edited. */
function templateBody(text: string): string | null {
  const lines = text.split('\n');
  while (lines[0]?.startsWith('# ') && !lines[0].includes('${{')) lines.shift();
  const name = lines.shift();
  if (!name || !/^name: [A-Za-z0-9][A-Za-z0-9 _-]{0,79}$/.test(name)) return null;
  return lines.join('\n');
}

export function validateWorkflow(canonical: string, override?: string | null): string {
  if (!override) return canonical;
  if (/[^\x20-\x7e\n]/.test(override)) {
    throw new BadRequestError('Workflow overrides may contain only printable ASCII characters and LF newlines.');
  }
  const body = templateBody(override);
  if (body === null || body !== templateBody(canonical)) {
    throw new BadRequestError('Only the workflow display name and leading comments are editable. Regenerate Preview after changing Configure.');
  }
  return override;
}
