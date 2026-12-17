import { NextRequest, NextResponse } from 'next/server';
import { graphConfigured, graphErrorMessage } from '@/lib/graph';
import { backupToOneDrive } from '@/lib/backup';
import { recordJob } from '@/lib/job-health';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

// Off since Dec 17, 2026 (Ben). To turn it back on, add { "path": "/api/cron/backup",
// "schedule": "0 9 * * *" } to vercel.json and its row in lib/job-health.ts.
// Backs up the database to OneDrive. Vercel sends
// "Authorization: Bearer <CRON_SECRET>".
export async function GET(req: NextRequest) {
  const secret = process.env.CRON_SECRET;
  if (!secret || req.headers.get('authorization') !== `Bearer ${secret}`) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  if (!graphConfigured()) return NextResponse.json({ skipped: 'Microsoft 365 not connected' });
  try {
    return NextResponse.json(await recordJob('backup', backupToOneDrive, r => `${r.file}, ${r.rows} rows`));
  } catch (e) {
    return NextResponse.json({ error: graphErrorMessage(e) }, { status: 502 });
  }
}
