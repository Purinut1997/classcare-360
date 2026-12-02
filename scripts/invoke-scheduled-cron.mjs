// Fail on provider errors as well as HTTP errors, without logging credentials or report bodies.
export async function invokeScheduledCron({ endpoint, secret, job, fetcher = fetch }) {
  if (!secret) throw new Error('Missing CRON_SECRET: set the same value in GitHub and Supabase function secrets');
  const response = await fetcher(endpoint, {
    method: 'POST', headers: {'Content-Type':'application/json','x-cron-secret':secret},
    body: JSON.stringify({job}), signal: AbortSignal.timeout(120000),
  });
  const result = await response.json();
  if (!response.ok || result.ok !== true || Number(result.digestsFailed || 0) > 0) {
    throw new Error(`Cron ${job} failed (HTTP ${response.status}, failed deliveries: ${Number(result.digestsFailed || 0)}). Check server delivery logs.`);
  }
  return {job, sent: result.digestsSent || 0, skipped: result.digestsSkipped || 0, evaluated: result.evaluatedWorkspaces || 0};
}
if (process.argv[1] && import.meta.url === new URL(process.argv[1], 'file:').href) {
  const ref = process.env.SUPABASE_PROJECT_REF;
  const secret = process.env.CRON_SECRET;
  const selectedJob = process.env.CRON_JOB || 'all';
  if (!ref || !/^[a-z0-9]+$/.test(ref)) throw new Error('Missing or invalid SUPABASE_PROJECT_REF repository variable');
  if (!['all','early_warning','morning_digest','evening_digest'].includes(selectedJob)) throw new Error('Invalid cron job');
  const endpoint = `https://${ref}.supabase.co/functions/v1/scheduled-automation-cron`;
  console.log(await invokeScheduledCron({endpoint,secret,job:'early_warning'}));
  if (selectedJob !== 'early_warning') console.log(await invokeScheduledCron({endpoint,secret,job:selectedJob}));
}
