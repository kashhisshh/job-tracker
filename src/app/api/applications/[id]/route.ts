import { apiUser, fail, json, originAllowed, readJson } from '@/lib/api';
import { deleteApplication, getApplication, updateApplication } from '@/lib/applications';
import { cleanMultiline, cleanText, isHttpUrl, isIsoDate, isSource, isStage } from '@/lib/validation';

type Context = { params: Promise<{ id: string }> };

export async function GET(_request: Request, context: Context) {
  const user = await apiUser();
  if (!user) return fail('Not signed in', 401);
  const { id } = await context.params;
  const application = await getApplication(user.id, id);
  if (!application) return fail('Application not found', 404);
  return json({ application });
}

export async function PATCH(request: Request, context: Context) {
  if (!originAllowed(request)) return fail('Bad origin', 403);
  const user = await apiUser();
  if (!user) return fail('Not signed in', 401);

  const { id } = await context.params;
  const body = await readJson(request);
  if (!body) return fail('Invalid JSON body');

  const patch: Parameters<typeof updateApplication>[2] = {};
  if ('stage' in body) {
    if (!isStage(body.stage)) return fail('Unknown stage');
    patch.stage = body.stage;
  }
  if ('company' in body) {
    const company = cleanText(body.company, 90);
    if (!company) return fail('Company cannot be empty');
    patch.company = company;
  }
  if ('role' in body) {
    const role = cleanText(body.role, 90);
    if (!role) return fail('Role cannot be empty');
    patch.role = role;
  }
  if ('source' in body) {
    if (!isSource(body.source)) return fail('Unknown source');
    patch.source = body.source;
  }
  if ('appliedOn' in body) {
    if (!isIsoDate(body.appliedOn)) return fail('Applied date must be YYYY-MM-DD');
    patch.appliedOn = body.appliedOn;
  }
  if ('jobUrl' in body) {
    if (body.jobUrl === null || body.jobUrl === '') patch.jobUrl = null;
    else if (!isHttpUrl(body.jobUrl)) return fail('Job link must start with http:// or https://');
    else patch.jobUrl = body.jobUrl.trim();
  }
  if ('notes' in body) patch.notes = cleanMultiline(body.notes);

  if (Object.keys(patch).length === 0) return fail('Nothing to update');

  const application = await updateApplication(user.id, id, patch);
  if (!application) return fail('Application not found', 404);
  return json({ application });
}

export async function DELETE(request: Request, context: Context) {
  if (!originAllowed(request)) return fail('Bad origin', 403);
  const user = await apiUser();
  if (!user) return fail('Not signed in', 401);
  const { id } = await context.params;
  const deleted = await deleteApplication(user.id, id);
  if (!deleted) return fail('Application not found', 404);
  return json({ ok: true });
}
