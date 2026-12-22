import { apiUser, fail, json, originAllowed, readJson } from '@/lib/api';
import { createApplication, listApplications } from '@/lib/applications';
import { cleanMultiline, cleanText, isHttpUrl, isIsoDate, isSource, isStage, todayIso } from '@/lib/validation';

export async function GET() {
  const user = await apiUser();
  if (!user) return fail('Not signed in', 401);
  const applications = await listApplications(user.id);
  return json({ applications });
}

export async function POST(request: Request) {
  if (!originAllowed(request)) return fail('Bad origin', 403);
  const user = await apiUser();
  if (!user) return fail('Not signed in', 401);

  const body = await readJson(request);
  if (!body) return fail('Invalid JSON body');

  const company = cleanText(body.company, 90);
  const role = cleanText(body.role, 90);
  const stage = isStage(body.stage) ? body.stage : 'applied';
  const source = isSource(body.source) ? body.source : 'other';
  const appliedOn = isIsoDate(body.appliedOn) ? body.appliedOn : todayIso();
  const jobUrl = isHttpUrl(body.jobUrl) ? body.jobUrl.trim() : null;
  const notes = cleanMultiline(body.notes);

  if (!company) return fail('Company is required');
  if (!role) return fail('Role is required');
  if (body.jobUrl && !jobUrl) return fail('Job link must start with http:// or https://');

  const application = await createApplication(user.id, { company, role, stage, source, appliedOn, jobUrl, notes });
  return json({ application }, 201);
}
