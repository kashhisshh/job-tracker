import { apiUser, fail, json, originAllowed, readJson } from '@/lib/api';
import { query, queryOne } from '@/lib/db';
import { createApplication } from '@/lib/applications';
import { cleanMultiline, cleanText, isHttpUrl, isIsoDate, isSource, isStage, todayIso } from '@/lib/validation';

/** Confirm a parsed email: write the application and link the import row to it. */
export async function POST(request: Request) {
  if (!originAllowed(request)) return fail('Bad origin', 403);
  const user = await apiUser();
  if (!user) return fail('Not signed in', 401);

  const body = await readJson(request);
  if (!body) return fail('Invalid JSON body');

  const importId = typeof body.importId === 'string' ? body.importId : '';
  if (!importId) return fail('importId is required');

  const row = await queryOne<{ id: string; status: string }>(
    'select id, status from imported_emails where user_id = $1 and id = $2',
    [user.id, importId],
  );
  if (!row) return fail('Import not found', 404);
  if (row.status === 'imported') return fail('This email was already added', 409);

  const company = cleanText(body.company, 90);
  const role = cleanText(body.role, 90);
  const stage = isStage(body.stage) ? body.stage : 'applied';
  const source = isSource(body.source) ? body.source : 'other';
  const appliedOn = isIsoDate(body.appliedOn) ? body.appliedOn : todayIso();
  const jobUrl = isHttpUrl(body.jobUrl) ? body.jobUrl.trim() : null;
  const notes = cleanMultiline(body.notes);

  if (!company) return fail('Company is required');
  if (!role) return fail('Role is required');

  const application = await createApplication(user.id, { company, role, stage, source, appliedOn, jobUrl, notes });

  await query(
    `update imported_emails
        set status = 'imported', application_id = $3, extracted = extracted || $4::jsonb
      where user_id = $1 and id = $2`,
    [user.id, importId, application.id, JSON.stringify({ confirmed: { company, role, stage, source, appliedOn } })],
  );

  return json({ application }, 201);
}
