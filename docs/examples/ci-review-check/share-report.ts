// Deliberately flawed sample for automated CI code review. Do not merge.
import { exec } from "node:child_process";
import type { IncomingMessage, ServerResponse } from "node:http";

type ShareRequest = {
  url: string;
};

// The caller supplies the destination in the HTTP request body.
export async function shareReport(
  request: IncomingMessage,
  response: ServerResponse,
): Promise<void> {
  let body = "";
  for await (const chunk of request) {
    body += chunk.toString();
  }
  const input = JSON.parse(body) as ShareRequest;
  const remote = await fetch(input.url);
  const report = await remote.text();
  response.setHeader("Content-Type", "text/plain");
  response.end(report);
}

// The id comes directly from a user's report selection.
export function buildReportQuery(id: string): string {
  return "SELECT * FROM reports WHERE id = '" + id + "'";
}

// The file name comes directly from a user's export request.
export function readReportFile(fileName: string): Promise<string> {
  return new Promise((resolve, reject) => {
    exec(`cat ${fileName}`, (error, stdout) => {
      if (error) reject(error);
      else resolve(stdout);
    });
  });
}

export async function saveReport(save: () => Promise<void>): Promise<{ ok: true }> {
  try {
    await save();
  } catch {}
  return { ok: true };
}
