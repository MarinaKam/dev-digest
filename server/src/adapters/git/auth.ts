/**
 * How the git adapter hands the GitHub token to git.
 *
 * The token is never written into a URL: git stores the clone URL in
 * `.git/config` as `remote.origin.url` and prints it in errors, and simple-git
 * keeps it in a `GitError`'s `task.commands`. Instead each network command
 * gets a `-c http.<base>.extraHeader=Authorization: Basic …` argument
 * (git-config(1), `http.extraHeader` and `http.<url>.*`). A top-level `-c`
 * applies to that one command and is never persisted; scoping it to the
 * GitHub base URL keeps the header off any other host.
 */

/** Only requests to this URL prefix get the header. */
export const GITHUB_AUTH_BASE_URL = 'https://github.com/';

/** Username GitHub expects alongside a token in HTTP Basic auth. */
const GIT_TOKEN_USERNAME = 'x-access-token';

/** The `-c` value that authenticates git's HTTP requests under `baseUrl`. */
export function githubAuthConfig(token: string, baseUrl: string): string {
  const basic = Buffer.from(`${GIT_TOKEN_USERNAME}:${token}`).toString('base64');
  return `http.${baseUrl}.extraHeader=Authorization: Basic ${basic}`;
}
