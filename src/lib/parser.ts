import type { Stage } from './validation';
import { todayIso } from './validation';

/**
 * Deterministic email parser.
 *
 * It recognises the templates that actually land in an inbox during a job
 * search: LinkedIn "your application was sent", Workday/Lever/Greenhouse
 * acknowledgements, Naukri and Wellfound confirmations, and plain rejections or
 * interview invitations from a human. Nothing here calls a model. When the
 * signals are thin the result comes back with a low confidence and the caller
 * can either ask the user or hand it to the AI classifier.
 */

export interface ParseInput {
  subject?: string | null;
  from?: string | null;
  text: string;
  receivedAt?: string | null;
}

export interface ParseResult {
  parser: 'deterministic';
  stage: Stage;
  company: string | null;
  role: string | null;
  appliedOn: string;
  confidence: number;
  signals: string[];
  needsReview: boolean;
  template: string;
}

/* -------------------------------------------------------------------------- */
/* Text helpers                                                                */
/* -------------------------------------------------------------------------- */

function tidy(value: string): string {
  return value
    .replace(/\s+/g, ' ')
    .replace(/^[\s"'“”‘’(\[]+/, '')
    .replace(/[\s"'“”‘’)\],.;:!]+$/, '')
    .replace(/\s+(team|careers|recruiting|talent acquisition)$/i, '')
    .trim();
}

function titleCaseIfShouting(value: string): string {
  if (value === value.toUpperCase() && value.length > 3) {
    return value
      .toLowerCase()
      .replace(/\b\w/g, (character) => character.toUpperCase());
  }
  return value;
}

function firstMatch(text: string, patterns: RegExp[]): { value: string; pattern: string } | null {
  for (const pattern of patterns) {
    const match = pattern.exec(text);
    if (match?.[1]) {
      const value = tidy(titleCaseIfShouting(match[1]));
      if (value.length >= 2 && value.length <= 90) return { value, pattern: pattern.source };
    }
  }
  return null;
}

/* -------------------------------------------------------------------------- */
/* Vocabulary                                                                  */
/* -------------------------------------------------------------------------- */

const REJECTION_PATTERNS = [
  /unfortunately[^.]{0,120}(not|unable|cannot|can't)/i,
  /not (be )?(moving|move) forward/i,
  /(decided|chosen) to (move forward|proceed|continue) with (other|another)/i,
  /regret to inform/i,
  /(was|were) not (selected|successful)/i,
  /(won't|will not) be (moving|progressing|taking)/i,
  /position has been (filled|closed)/i,
  /no longer (under consideration|considering)/i,
  /we (have )?decided not to/i,
];

const INTERVIEW_PATTERNS = [
  /(invite|inviting) you (to|for) (an? )?(interview|call|chat|conversation)/i,
  /(would like|want) to (schedule|set up|arrange) (an? )?(interview|call|chat|conversation)/i,
  /schedule (an? )?(interview|call|conversation)/i,
  /(next|first) (round|stage) (of )?(the )?(interview|process)/i,
  /technical (interview|round|screen)/i,
  /(available|availability) for (an? )?(interview|call)/i,
];

const ACK_PATTERNS = [
  /(received|got) your application/i,
  /thank you for (applying|your application|your interest)/i,
  /application (has been|was) (received|submitted)/i,
  /under review/i,
  /(we|our team) (will|'ll) (review|be in touch)/i,
];

const APPLIED_PATTERNS = [
  /your application was sent/i,
  /application (was |has been )?(sent|submitted)/i,
  /you (have )?(successfully )?applied/i,
  /thanks for applying/i,
  /thank you for applying/i,
];

/* -------------------------------------------------------------------------- */
/* Company / role extraction                                                   */
/* -------------------------------------------------------------------------- */

const COMPANY_PATTERNS = [
  /your application (?:was |has been )?sent to ([^\n.!]{2,80})/i,
  /application (?:was |has been )?(?:sent|submitted) to ([^\n.!]{2,80})/i,
  /(?:successfully )?applied (?:to|at) ([^\n.!]{2,80})/i,
  /thanks for applying to ([^\n.!]{2,80})/i,
  /thank you for applying (?:to|at) ([^\n.!]{2,80})/i,
  /applying to ([^\n.!]{2,80})/i,
  /application (?:to|at|with) ([^\n.!]{2,80})/i,
  /your interest in ([^\n.!]{2,80})/i,
  /(?:role|position|opening|opportunity) (?:at|with) ([^\n.!]{2,80})/i,
  /at ([A-Z][^\n.!,]{1,60}?)(?:[,.]|$)/,
];

const ROLE_PATTERNS = [
  /(?:for|as) the ([^\n.!]{2,80}?) (?:position|role|opening|opportunity)/i,
  /position of ([^\n.!]{2,80})/i,
  /(?:the|your) ([^\n.!]{2,80}?) (?:position|role|opening) (?:at|with)/i,
  /application for (?:the )?([^\n.!]{2,80}?)(?: (?:position|role|opening))?(?: at |$|\.|,)/i,
  /(?:applied|applying) (?:for|to) (?:the )?([^\n.!]{2,80}?)(?: (?:position|role))?(?: at |$|\.|,)/i,
  /your application to ([^\n.!]{2,80}?) at /i,
];

function fromSubject(subject: string | null | undefined): { company: string | null; role: string | null } {
  if (!subject) return { company: null, role: null };
  const cleaned = tidy(subject.replace(/^(re|fwd):\s*/gi, ''));

  // "Role at Company" / "Role - Company" / "Role | Company"
  const atSplit = /^(.{2,80}?)\s+(?:at|@)\s+(.{2,80})$/.exec(cleaned);
  if (atSplit) return { role: tidy(atSplit[1]), company: tidy(atSplit[2]) };

  const dashSplit = /^(.{2,80}?)\s+[-–|]\s+(.{2,80})$/.exec(cleaned);
  if (dashSplit) return { role: tidy(dashSplit[1]), company: tidy(dashSplit[2]) };

  // "Your application to Company"
  const applicationTo = /^(?:your )?application (?:to|at|with) (.{2,80})$/i.exec(cleaned);
  if (applicationTo) return { company: tidy(applicationTo[1]), role: null };

  return { company: null, role: null };
}

function companyFromAddress(from: string | null | undefined): string | null {
  if (!from) return null;
  const match = /@([^@\s>]+)$/.exec(from.trim().replace(/>$/, ''));
  if (!match) return null;
  const host = match[1].toLowerCase();
  const freeMail = ['gmail.com', 'outlook.com', 'yahoo.com', 'hotmail.com', 'icloud.com', 'proton.me', 'protonmail.com'];
  if (freeMail.some((domain) => host === domain || host.endsWith(`.${domain}`))) return null;
  const platform = [
    'linkedin.com', 'naukri.com', 'wellfound.com', 'instahyre.com', 'foundit.in', 'indeed.com',
    'lever.co', 'greenhouse.io', 'myworkday.com', 'workday.com', 'smartrecruiters.com', 'workable.com',
    'zohorecruit.com', 'recruitee.com', 'bamboohr.com', 'icims.com', 'successfactors.com', 'taleo.net',
  ];
  if (platform.some((domain) => host === domain || host.endsWith(`.${domain}`))) return null;
  const label = host.split('.').filter((part) => !['www', 'mail', 'email', 'no-reply', 'noreply', 'careers', 'jobs', 'hire', 'talent'].includes(part))[0];
  if (!label || label.length < 3) return null;
  return label.charAt(0).toUpperCase() + label.slice(1);
}

/**
 * Many confirmations put the role on its own line, followed by a line that
 * starts with the company and a location ("Senior Frontend Engineer" /
 * "Northwind Labs, Bengaluru, Karnataka, India"). Use that when the prose patterns miss.
 */
function roleFromLines(text: string, company: string | null): string | null {
  const lines = text
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean);
  for (let index = 0; index < lines.length - 1; index += 1) {
    const line = lines[index];
    const next = lines[index + 1];
    const looksLikeTitle = line.length >= 3 && line.length <= 70 && /[A-Za-z]/.test(line) && !/[.!?]$/.test(line);
    const startsWithCompany = company ? next.toLowerCase().startsWith(company.toLowerCase()) : /^[A-Z][^,]{2,40},/.test(next);
    if (looksLikeTitle && startsWithCompany && !/linkedin|indeed|naukri/i.test(line)) return line;
  }
  return null;
}

function detectTemplate(text: string, from: string | null | undefined): string {
  const sender = (from ?? '').toLowerCase();
  if (sender.includes('linkedin.com')) return 'linkedin';
  if (sender.includes('workday') || sender.includes('myworkdayjobs')) return 'workday';
  if (sender.includes('lever.co')) return 'lever';
  if (sender.includes('greenhouse.io')) return 'greenhouse';
  if (sender.includes('naukri.com')) return 'naukri';
  if (sender.includes('wellfound.com')) return 'wellfound';
  if (/your application was sent/i.test(text)) return 'linkedin';
  if (/thanks for applying/i.test(text)) return 'lever';
  return 'generic';
}

function detectStage(text: string): { stage: Stage; signal: string | null } {
  if (REJECTION_PATTERNS.some((pattern) => pattern.test(text))) {
    return { stage: 'rejected', signal: 'rejection language' };
  }
  if (INTERVIEW_PATTERNS.some((pattern) => pattern.test(text))) {
    return { stage: 'interview', signal: 'interview invitation' };
  }
  if (ACK_PATTERNS.some((pattern) => pattern.test(text))) {
    return { stage: 'replied', signal: 'acknowledgement' };
  }
  if (APPLIED_PATTERNS.some((pattern) => pattern.test(text))) {
    return { stage: 'applied', signal: 'application confirmation' };
  }
  return { stage: 'applied', signal: null };
}

function resolveDate(input: ParseInput): string {
  if (input.receivedAt) {
    const parsed = Date.parse(input.receivedAt);
    if (Number.isFinite(parsed)) return new Date(parsed).toISOString().slice(0, 10);
  }
  return todayIso();
}

/* -------------------------------------------------------------------------- */
/* Parser                                                                      */
/* -------------------------------------------------------------------------- */

export function parseEmail(input: ParseInput): ParseResult {
  const text = input.text.replace(/\r\n/g, '\n');
  const haystack = `${input.subject ?? ''}\n${text}`;
  const signals: string[] = [];

  const template = detectTemplate(haystack, input.from);
  signals.push(`template:${template}`);

  const stageResult = detectStage(haystack);
  if (stageResult.signal) signals.push(stageResult.signal);

  const subjectParts = fromSubject(input.subject);
  let company = firstMatch(haystack, COMPANY_PATTERNS)?.value ?? subjectParts.company ?? null;
  let role = firstMatch(haystack, ROLE_PATTERNS)?.value ?? subjectParts.role ?? null;

  if (!role) {
    const lineRole = roleFromLines(text, company);
    if (lineRole) {
      role = tidy(lineRole);
      signals.push('role from the title line');
    }
  }

  if (!company) {
    const fromDomain = companyFromAddress(input.from);
    if (fromDomain) {
      company = fromDomain;
      signals.push('company from sender domain');
    }
  }

  // Loose patterns sometimes capture a phrase like "the Frontend Developer
  // role at Northwind Labs". Reduce that to the company itself.
  if (company) {
    company = tidy(company.replace(/^the\s+/i, ''));
    const phrase = /^(?:the\s+)?(.+?)\s+(?:role|position|opening|opportunity)\s+(?:at|with)\s+(.+)$/i.exec(company);
    if (phrase) company = tidy(phrase[2]);
  }
  if (role) {
    role = tidy(
      role
        .replace(/^(interest in|application for|applying for|application to)\s+/i, '')
        .replace(/^the\s+/i, '')
        .replace(/\s+(role|position)$/i, ''),
    );
  }

  // Guard against obvious non-companies picked up by the loose patterns.
  const junk = /^(you|your|us|the role|the position|our team|this role|this position)$/i;
  if (company && junk.test(company)) company = null;
  if (role && junk.test(role)) role = null;
  if (role && company && role.toLowerCase() === company.toLowerCase()) role = null;

  let confidence = 0.3;
  if (stageResult.signal) confidence += 0.2;
  if (company) confidence += 0.25;
  if (role) confidence += 0.2;
  if (template !== 'generic') confidence += 0.1;
  if (company && role) confidence += 0.05;
  confidence = Math.min(0.95, Number(confidence.toFixed(2)));

  const needsReview = confidence < 0.7 || !company || !role;

  return {
    parser: 'deterministic',
    stage: stageResult.stage,
    company,
    role,
    appliedOn: resolveDate(input),
    confidence,
    signals,
    needsReview,
    template,
  };
}
