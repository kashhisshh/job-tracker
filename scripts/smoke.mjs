#!/usr/bin/env node
/**
 * End-to-end smoke test against a running server.
 *
 *   BASE_URL=http://localhost:3000 SHOT_DIR=/downloads/shots npm run smoke
 *
 * Signs in to the seeded demo account, walks the board, drafts a follow-up,
 * imports a pasted email, and saves a screenshot at each step. Exits non-zero
 * if any step fails, so it doubles as the deploy check.
 */
import { mkdir } from 'node:fs/promises';
import puppeteer from 'puppeteer-core';

const BASE = process.env.BASE_URL ?? 'http://localhost:3000';
const SHOTS = process.env.SHOT_DIR ?? '/downloads/shots';
const CHROME = process.env.CHROME_PATH ?? '/usr/bin/google-chrome';
const EMAIL = process.env.DEMO_EMAIL ?? 'demo@jobtracker.local';
const PASSWORD = process.env.DEMO_PASSWORD ?? 'demo1234';

await mkdir(SHOTS, { recursive: true });

const browser = await puppeteer.launch({
  executablePath: CHROME,
  headless: true,
  args: ['--no-sandbox', '--disable-dev-shm-usage', '--hide-scrollbars'],
  defaultViewport: { width: 1440, height: 950, deviceScaleFactor: 2 },
});

const page = await browser.newPage();
page.on('dialog', (dialog) => dialog.accept());
const problems = [];
page.on('pageerror', (error) => problems.push(`page error: ${error.message}`));
page.on('console', (message) => {
  if (message.type() === 'error') problems.push(`console error: ${message.text()}`);
});

const shot = async (name, options = {}) => {
  await page.screenshot({ path: `${SHOTS}/${name}.png`, ...options });
  console.log(`shot  ${name}.png`);
};

const clickText = async (text, tag = 'button') => {
  const clicked = await page.evaluate(
    (needle, selector) => {
      const nodes = Array.from(document.querySelectorAll(selector));
      const target = nodes.find((node) => (node.textContent ?? '').trim().toLowerCase().includes(needle.toLowerCase()));
      if (!target) return false;
      target.scrollIntoView({ block: 'center' });
      target.click();
      return true;
    },
    text,
    tag,
  );
  if (!clicked) throw new Error(`could not find ${tag} containing "${text}"`);
};

const waitForText = (text, timeout = 15000) =>
  page.waitForFunction(
    (needle) => document.body.innerText.toLowerCase().includes(needle.toLowerCase()),
    { timeout },
    text,
  );

try {
  // 1. Landing page
  await page.goto(`${BASE}/`, { waitUntil: 'networkidle0' });
  await waitForText('Every application');
  await shot('01-landing');

  // 2. Sign in to the demo account
  await page.goto(`${BASE}/login`, { waitUntil: 'networkidle0' });
  // The fields may arrive prefilled with the demo credentials; select all
  // before typing so the value is replaced rather than appended to.
  await page.click('#email', { clickCount: 3 });
  await page.type('#email', EMAIL);
  await page.click('#password', { clickCount: 3 });
  await page.type('#password', PASSWORD);
  await Promise.all([page.waitForNavigation({ waitUntil: 'networkidle0' }), page.click('button[type="submit"]')]);
  await waitForText('Your board');
  const countBefore = await page.evaluate(() => {
    const match = /(\d+) applications/.exec(document.body.innerText);
    return match ? Number(match[1]) : -1;
  });
  await shot('02-board', { fullPage: true });

  // 3. A single application, with its history
  // The board is ordered newest first, so walk from the oldest card towards the
  // newest until one is still waiting on a reply and old enough to nudge.
  const cardHrefs = await page.$$eval('main a[href^="/applications/"]:not([href="/applications/new"])', (links) =>
    Array.from(new Set(links.map((link) => link.getAttribute('href')))),
  );
  if (cardHrefs.length === 0) throw new Error('no application cards on the board');

  let opened = false;
  for (const href of cardHrefs.reverse().slice(0, 10)) {
    await page.goto(`${BASE}${href}`, { waitUntil: 'networkidle0' });
    await waitForText('History');
    const canDraft = await page.evaluate(() =>
      Array.from(document.querySelectorAll('button')).some((node) =>
        (node.textContent ?? '').toLowerCase().includes('draft follow-up'),
      ),
    );
    if (canDraft) {
      opened = true;
      break;
    }
  }
  if (!opened) throw new Error('no application offered a follow-up draft');
  await shot('03-application', { fullPage: true });

  // 4. Draft a follow-up (AI if a key is set, template otherwise)
  const hasFollowUp = await page.evaluate(() =>
    Array.from(document.querySelectorAll('button')).some((node) =>
      (node.textContent ?? '').toLowerCase().includes('draft'),
    ),
  );
  if (hasFollowUp) {
    await clickText('draft');
    await page.waitForFunction(
      () => document.body.innerText.toLowerCase().includes('copy') || document.body.innerText.toLowerCase().includes('template'),
      { timeout: 25000 },
    );
    await shot('04-followup', { fullPage: true });
  } else {
    console.log('note  no follow-up button on this card (too recent)');
  }

  // 5. Import a pasted confirmation email
  await page.goto(`${BASE}/import`, { waitUntil: 'networkidle0' });
  await waitForText('Paste the email');
  await clickText('LinkedIn confirmation');
  await clickText('Read email');
  await waitForText('What it read');
  await shot('05-import-parsed', { fullPage: true });

  await clickText('Add to board');
  await waitForText('Added to your board');
  await shot('06-import-committed', { fullPage: true });

  // Put the board back the way it was: the card this run created is deleted
  // through the app's own delete button, so a smoke run never leaves the demo
  // board with a duplicate.
  const createdHref = await page.evaluate(() => {
    const link = Array.from(document.querySelectorAll('a')).find((node) =>
      (node.textContent ?? '').toLowerCase().includes('open the application'),
    );
    return link ? link.getAttribute('href') : null;
  });
  if (!createdHref) throw new Error('the committed card has no link to open it');
  await page.goto(`${BASE}${createdHref}`, { waitUntil: 'networkidle0' });
  await waitForText('History');
  await clickText('delete');
  await page.waitForFunction(
    () => window.location.pathname === '/board' || document.body.innerText.includes('Your board'),
    { timeout: 20000 },
  );
  const countAfter = await page.evaluate(() => {
    const match = /(\d+) applications/.exec(document.body.innerText);
    return match ? Number(match[1]) : -1;
  });
  if (countBefore !== countAfter) {
    throw new Error(`the board went from ${countBefore} to ${countAfter} applications; cleanup failed`);
  }
  console.log(`ok    board back to ${countAfter} applications after cleanup`);

  console.log('ok    all steps passed');
  if (problems.length) {
    console.log('note  browser problems seen:');
    for (const problem of problems) console.log(`      ${problem}`);
  }
} catch (error) {
  await shot('99-failure', { fullPage: true }).catch(() => undefined);
  console.error(`failed: ${error.message}`);
  for (const problem of problems) console.error(`      ${problem}`);
  process.exitCode = 1;
} finally {
  await browser.close();
}
