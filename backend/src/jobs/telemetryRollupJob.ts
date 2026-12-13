import { pathToFileURL } from 'node:url';
import {
  createSupabaseAdminClient,
  type SupabaseAdminClient,
  type TelemetryRollupSummary,
} from '../supabaseAdminService.js';

export async function executeTelemetryRollupJob(
  client: Pick<SupabaseAdminClient, 'runTelemetryRollup'> = createSupabaseAdminClient(),
  options: { retentionDays?: number; targetMonth?: string } = {}
): Promise<TelemetryRollupSummary> {
  const result = await client.runTelemetryRollup(options);
  console.log('[hsg-telemetry-rollup-job]', JSON.stringify(result));
  return result;
}

const isDirectExecution =
  typeof process !== 'undefined' &&
  Array.isArray(process.argv) &&
  Boolean(process.argv[1]) &&
  import.meta.url === pathToFileURL(process.argv[1]).href;

if (isDirectExecution) {
  executeTelemetryRollupJob()
    .then(() => {
      process.exit(0);
    })
    .catch((err) => {
      console.error(
        '[hsg-telemetry-rollup-job] failed:',
        err instanceof Error ? err.message : err
      );
      process.exit(1);
    });
}
