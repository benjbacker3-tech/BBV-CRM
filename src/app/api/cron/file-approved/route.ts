import { NextRequest, NextResponse } from 'next/server';
import { all, run } from '@/lib/db';
import { graphConfigured } from '@/lib/graph';
import { RULES_VERSION, fileFromReview } from '@/lib/mail-filing';
import { recordJob } from '@/lib/job-health';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

// Daily Vercel cron (vercel.json), 10:30am Mountain. Ben answers the "Files to place" list in
// his daily CFO/COO email; the 9am Backer Books run writes his answers into
// email_file_approvals (property-accounting scripts/finance/files-review.mjs). This files
// or dismisses each one the same way the review buttons on the email-files page do.
// Vercel sends "Authorization: Bearer <CRON_SECRET>".
export async function GET(req: NextRequest) {
  const secret = process.env.CRON_SECRET;
  if (!secret || req.headers.get('authorization') !== `Bearer ${secret}`) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  if (!graphConfigured()) return NextResponse.json({ skipped: 'Microsoft 365 not connected' });
  await run(`CREATE TABLE IF NOT EXISTS email_file_approvals (
    email_file_id INTEGER PRIMARY KEY, action TEXT NOT NULL, deal_id INTEGER, folder TEXT,
    created_at TEXT DEFAULT (datetime('now')), done_at TEXT, result TEXT)`);
  return NextResponse.json(await recordJob('file-approved', async () => {
    const todo = await all<{ email_file_id: number; action: string; deal_id: number | null; folder: string | null }>(
      'SELECT email_file_id, action, deal_id, folder FROM email_file_approvals WHERE done_at IS NULL ORDER BY created_at');
    const out: { id: number; ok: boolean; note: string }[] = [];
    const started = Date.now();
    for (const a of todo) {
      if (Date.now() - started > 45_000) break; // the rest wait for tomorrow
      let ok = true, note = '';
      try {
        if (a.action === 'dismiss') {
          await run('UPDATE email_files SET status = ?, rules_version = ? WHERE id = ? AND status = ?', ['dismissed', RULES_VERSION, a.email_file_id, 'review']);
          note = 'dismissed';
        } else {
          const rec = await fileFromReview(a.email_file_id, a.deal_id ?? null, a.folder ?? '');
          note = `filed to ${rec.folder || 'deal folder'}`;
        }
      } catch (e) { ok = false; note = e instanceof Error ? e.message : String(e); }
      await run("UPDATE email_file_approvals SET done_at = datetime('now'), result = ? WHERE email_file_id = ?", [(ok ? 'ok: ' : 'error: ') + note, a.email_file_id]);
      out.push({ id: a.email_file_id, ok, note });
    }
    return { processed: out.length, waiting: todo.length - out.length, results: out };
  }, r => `${r.processed} handled${r.waiting ? `, ${r.waiting} wait for tomorrow` : ''}`));
}
