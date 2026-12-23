import { htmlToText } from '../src/lib/gmail';
import { parseEmail } from '../src/lib/parser';

const html = `<html><head><style>.x{color:red}</style><script>var a=1;</script></head>
<body><table><tr><td><p>Hi there,</p>
<p>Thank you for your interest in the <strong>Frontend Developer</strong> role at <b>Fernwood Digital</b>.</p>
<p>After careful review, we have decided to move forward with other candidates.</p>
<p>Best wishes,<br/>Fernwood Digital Recruiting</p></td></tr></table></body></html>`;

const text = htmlToText(html);
console.log('--- extracted text ---');
console.log(text);
console.log('--- parse ---');
const parsed = parseEmail({
  text,
  subject: 'Update on your application',
  from: 'talent@fernwooddigital.example',
  receivedAt: '2026-12-20T10:00:00Z',
});
console.log(JSON.stringify({ stage: parsed.stage, company: parsed.company, role: parsed.role, confidence: parsed.confidence, needsReview: parsed.needsReview }, null, 2));

const ok = parsed.stage === 'rejected' && parsed.company === 'Fernwood Digital' && /Frontend Developer/i.test(parsed.role ?? '');
console.log(ok ? 'PASS html-only rejection email' : 'FAIL html-only rejection email');
process.exitCode = ok ? 0 : 1;
