import type { Env } from "../types.js";

export async function triggerGithubWorkflow(
  env: Env,
  workflowFile: string,
  inputs: Record<string, string>,
  fetchImpl?: typeof fetch
): Promise<void> {
  const doFetch = fetchImpl ?? ((input: RequestInfo | URL, init?: RequestInit) => globalThis.fetch(input, init));
  if (!env.GITHUB_TOKEN || !env.GITHUB_REPO) {
    throw new Error("GITHUB_TOKEN and GITHUB_REPO are required to trigger GitHub Actions");
  }
  const url = `https://api.github.com/repos/${env.GITHUB_REPO}/actions/workflows/${workflowFile}/dispatches`;
  const resp = await doFetch(url, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${env.GITHUB_TOKEN}`,
      Accept: "application/vnd.github+json",
      "Content-Type": "application/json",
      "User-Agent": "ai-papers-worker",
    },
    body: JSON.stringify({
      ref: "main",
      inputs,
    }),
  });
  if (!resp.ok) {
    const detail = await resp.text();
    throw new Error(`GitHub dispatch failed (${resp.status}): ${detail}`);
  }
}
