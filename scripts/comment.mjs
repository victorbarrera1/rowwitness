import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

export async function postSummary(env, request = fetch) {
  const event = JSON.parse(readFileSync(env.GITHUB_EVENT_PATH, 'utf8'));
  if (env.GITHUB_EVENT_NAME !== 'pull_request' || event.pull_request?.head?.repo?.full_name !== env.GITHUB_REPOSITORY)
    return;
  const id = event.pull_request.number;
  if (!Number.isSafeInteger(id) || !env.RW_TOKEN) throw new Error('Missing PR number or token');
  const marker = '<!-- rowwitness:summary -->';
  const body = marker + '\n' + readFileSync(join(env.RW_REPORT, 'summary.md'), 'utf8');
  const root = env.GITHUB_API_URL + '/repos/' + env.GITHUB_REPOSITORY + '/issues/';
  const call = async (url, method = 'GET') => {
    const res = await request(root + url, {
      method,
      redirect: 'error',
      signal: AbortSignal.timeout(15000),
      headers: {
        Authorization: 'Bearer ' + env.RW_TOKEN,
        Accept: 'application/vnd.github+json',
        'Content-Type': 'application/json',
      },
      ...(method === 'GET' ? {} : { body: JSON.stringify({ body }) }),
    });
    if (!res.ok) throw new Error('GitHub returned HTTP ' + res.status);
    return res.json();
  };
  for (let page = 1; page <= 20; page++) {
    const comments = await call(id + '/comments?per_page=100&page=' + page);
    const previous = comments.find((c) => c.user?.login === 'github-actions[bot]' && c.body?.startsWith(marker));
    if (previous) return call('comments/' + previous.id, 'PATCH');
    if (comments.length < 100) return call(id + '/comments', 'POST');
  }
  throw new Error('Too many comments to safely determine whether a summary exists');
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    await postSummary(process.env);
  } catch (err) {
    console.warn('RowWitness could not update the comment. See the job summary.', err.message);
  }
}
