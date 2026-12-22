import { apiUser, fail, json, originAllowed } from '@/lib/api';
import { getApplication } from '@/lib/applications';
import { aiConfigured, aiQuota, draftFollowUpWithAI, followUpDays, recordAiUsage, templateFollowUp } from '@/lib/ai';
import { daysBetween } from '@/lib/validation';

type Context = { params: Promise<{ id: string }> };

/**
 * Drafts a follow-up for an application that has been sitting at applied or
 * replied for a while. Uses the model when configured and inside quota,
 * otherwise falls back to the template so the feature never dead-ends.
 */
export async function POST(request: Request, context: Context) {
  if (!originAllowed(request)) return fail('Bad origin', 403);
  const user = await apiUser();
  if (!user) return fail('Not signed in', 401);

  const { id } = await context.params;
  const application = await getApplication(user.id, id);
  if (!application) return fail('Application not found', 404);

  const age = daysBetween(application.applied_on);
  if (age < followUpDays() && application.stage !== 'replied') {
    return fail(`Follow-ups open after ${followUpDays()} days (this one is ${age} days old)`, 422, { days: age });
  }

  if (aiConfigured()) {
    const quota = await aiQuota(user.id);
    if (quota.allowed) {
      const drafted = await draftFollowUpWithAI(application, user.name);
      if (drafted) {
        await recordAiUsage(user.id, 'followup', drafted.inputTokens, drafted.outputTokens);
        return json({ message: drafted.message, source: 'ai', days: age });
      }
    }
  }

  return json({ message: templateFollowUp(application, user.name), source: 'template', days: age });
}
