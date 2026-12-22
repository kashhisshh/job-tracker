import { randomUUID } from 'node:crypto';
import { query, queryOne, withTransaction } from './db';
import { STAGES, type Source, type Stage, todayIso } from './validation';

export interface Application {
  id: string;
  company: string;
  role: string;
  stage: Stage;
  source: Source;
  applied_on: string;
  last_activity_on: string;
  job_url: string | null;
  notes: string | null;
  created_at: string;
  updated_at: string;
}

export interface ApplicationEvent {
  id: string;
  kind: string;
  from_stage: string | null;
  to_stage: string | null;
  note: string | null;
  created_at: string;
}

const COLUMNS = `id, company, role, stage, source,
  to_char(applied_on, 'YYYY-MM-DD') as applied_on,
  to_char(last_activity_on, 'YYYY-MM-DD') as last_activity_on,
  job_url, notes, created_at, updated_at`;

export async function listApplications(userId: string): Promise<Application[]> {
  return query<Application>(
    `select ${COLUMNS} from applications where user_id = $1 order by applied_on desc, created_at desc`,
    [userId],
  );
}

export async function getApplication(userId: string, id: string): Promise<Application | null> {
  return queryOne<Application>(`select ${COLUMNS} from applications where user_id = $1 and id = $2`, [userId, id]);
}

export async function listEvents(userId: string, applicationId: string): Promise<ApplicationEvent[]> {
  return query<ApplicationEvent>(
    `select id, kind, from_stage, to_stage, note, created_at
       from application_events
      where user_id = $1 and application_id = $2
      order by created_at desc`,
    [userId, applicationId],
  );
}

export interface CreateApplicationInput {
  company: string;
  role: string;
  stage: Stage;
  source: Source;
  appliedOn: string;
  jobUrl?: string | null;
  notes?: string | null;
}

export async function createApplication(userId: string, input: CreateApplicationInput): Promise<Application> {
  const id = randomUUID();
  await withTransaction(async (q) => {
    await q(
      `insert into applications
         (id, user_id, company, role, stage, source, applied_on, last_activity_on, job_url, notes)
       values ($1, $2, $3, $4, $5, $6, $7, $7, $8, $9)`,
      [id, userId, input.company, input.role, input.stage, input.source, input.appliedOn, input.jobUrl ?? null, input.notes ?? null],
    );
    await q(
      `insert into application_events (id, application_id, user_id, kind, to_stage, note)
       values ($1, $2, $3, 'created', $4, $5)`,
      [randomUUID(), id, userId, input.stage, `Added from the ${input.source} application`],
    );
  });
  const created = await getApplication(userId, id);
  if (!created) throw new Error('Application insert failed');
  return created;
}

export interface UpdateApplicationInput {
  stage?: Stage;
  notes?: string | null;
  company?: string;
  role?: string;
  source?: Source;
  appliedOn?: string;
  jobUrl?: string | null;
}

export async function updateApplication(
  userId: string,
  id: string,
  input: UpdateApplicationInput,
): Promise<Application | null> {
  const existing = await getApplication(userId, id);
  if (!existing) return null;

  const next = {
    company: input.company ?? existing.company,
    role: input.role ?? existing.role,
    stage: input.stage ?? existing.stage,
    source: input.source ?? existing.source,
    applied_on: input.appliedOn ?? existing.applied_on,
    job_url: input.jobUrl !== undefined ? input.jobUrl : existing.job_url,
    notes: input.notes !== undefined ? input.notes : existing.notes,
  };
  const stageChanged = next.stage !== existing.stage;

  await withTransaction(async (q) => {
    await q(
      `update applications
          set company = $3, role = $4, stage = $5, source = $6, applied_on = $7,
              job_url = $8, notes = $9, last_activity_on = $10, updated_at = now()
        where user_id = $1 and id = $2`,
      [
        userId,
        id,
        next.company,
        next.role,
        next.stage,
        next.source,
        next.applied_on,
        next.job_url,
        next.notes,
        stageChanged ? todayIso() : existing.last_activity_on,
      ],
    );
    if (stageChanged) {
      await q(
        `insert into application_events (id, application_id, user_id, kind, from_stage, to_stage)
         values ($1, $2, $3, 'stage_change', $4, $5)`,
        [randomUUID(), id, userId, existing.stage, next.stage],
      );
    }
  });

  return getApplication(userId, id);
}

export async function deleteApplication(userId: string, id: string): Promise<boolean> {
  const rows = await query<{ id: string }>('delete from applications where user_id = $1 and id = $2 returning id', [
    userId,
    id,
  ]);
  return rows.length > 0;
}

export interface BoardStats {
  total: number;
  active: number;
  interviews: number;
  offers: number;
  rejected: number;
  replied: number;
  responseRate: number;
  byStage: Record<Stage, number>;
}

export function boardStats(applications: Application[]): BoardStats {
  const byStage = Object.fromEntries(STAGES.map((stage) => [stage, 0])) as Record<Stage, number>;
  for (const application of applications) byStage[application.stage] += 1;
  const total = applications.length;
  const responded = byStage.replied + byStage.interview + byStage.offer + byStage.rejected;
  return {
    total,
    active: byStage.applied + byStage.replied + byStage.interview,
    interviews: byStage.interview,
    offers: byStage.offer,
    rejected: byStage.rejected,
    replied: byStage.replied,
    responseRate: total === 0 ? 0 : Math.round((responded / total) * 100),
    byStage,
  };
}
