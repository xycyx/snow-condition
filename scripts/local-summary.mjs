#!/usr/bin/env node
// AI summary and Chinese translations of the NWAC text on your own computer, with the Claude Code (or another) CLI you are already signed in to:
// no API key on GitHub. It downloads the site's latest data, asks the CLI for the summary as JSON,
// writes ai/summary.json and pushes it. The push starts the site's build, which shows the summary
// (build-data.mjs reads ai/summary.json while it is less than 12 hours old).
//
//   node scripts/local-summary.mjs              # Claude Code: `claude -p`
//   node scripts/local-summary.mjs --force      # even if the inputs did not change
//   node scripts/local-summary.mjs --no-push    # write the files only
//   node scripts/local-summary.mjs --no-summary # translations only (or --no-translate)
//   AI_CMD='copilot -p "$(cat)"' node scripts/local-summary.mjs   # any CLI: prompt on stdin, answer on stdout
//
// Run it from your clone of the repository. Schedule it with cron or launchd (see README).
import { spawn, execFileSync } from 'node:child_process';
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { SYSTEM, SCHEMA, summaryInput, inputKey } from './ai-summary.mjs';
import { collectTexts, TRANSLATE_SYSTEM } from './translate.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const out = join(root, 'ai', 'summary.json');
const args = new Set(process.argv.slice(2));
const MAX_AGE_H = 6;

function siteUrl() {
  if (process.env.SITE_URL) return process.env.SITE_URL.replace(/\/$/, '');
  const remote = execFileSync('git', ['-C', root, 'remote', 'get-url', 'origin'], { encoding: 'utf8' }).trim();
  const m = remote.match(/github\.com[:/]([^/]+)\/([^/.]+)/);
  if (!m) throw new Error(`can't tell the site from the git remote ${remote}; set SITE_URL`);
  return `https://${m[1].toLowerCase()}.github.io/${m[2]}`;
}

/** Run a command with `input` on stdin; resolve stdout. */
function run(cmd, argv, input, opts = {}) {
  return new Promise((resolve, reject) => {
    const p = spawn(cmd, argv, { stdio: ['pipe', 'pipe', 'inherit'], ...opts });
    let outText = '';
    p.stdout.on('data', d => { outText += d; });
    p.on('error', reject);
    p.on('close', code => (code === 0 ? resolve(outText) : reject(new Error(`${cmd} exited with ${code}`))));
    p.stdin.end(input);
  });
}

/** First {...} block in the text, parsed. */
function extractJson(text) {
  const a = text.indexOf('{'), b = text.lastIndexOf('}');
  if (a < 0 || b <= a) throw new Error('no JSON in the answer');
  return JSON.parse(text.slice(a, b + 1));
}

function check(s) {
  for (const k of SCHEMA.required) if (!(k in s)) throw new Error(`answer is missing "${k}"`);
  if (!Array.isArray(s.days)) throw new Error('"days" is not a list');
  for (const d of s.days) { d.picks ||= []; d.avoid ||= []; }
  s.hazards ||= []; s.disagreements ||= [];
  s.obsNotes ||= [];
  s.discussion ||= { points: [], lesson: [] }; s.discussion.points ||= []; s.discussion.lesson ||= [];
  return s;
}

// The site's latest data: DATA_FILE (a local copy), DATA_URL, the 'data' branch the build pushes, or the deployed page.
function dataBranchUrl() {
  const remote = execFileSync('git', ['-C', root, 'remote', 'get-url', 'origin'], { encoding: 'utf8' }).trim();
  const m = remote.match(/github\.com[:/]([^/]+)\/([^/.]+)/);
  return m ? `https://raw.githubusercontent.com/${m[1]}/${m[2]}/data/latest.json` : null;
}
async function loadData() {
  if (process.env.DATA_FILE) return JSON.parse(await readFile(process.env.DATA_FILE, 'utf8'));
  const urls = [process.env.DATA_URL, dataBranchUrl(), `${siteUrl()}/data/latest.json`].filter(Boolean);
  for (const u of urls) {
    try { const r = await fetch(u, { cache: 'no-store' }); if (r.ok) { console.log(`Data: ${u}`); return await r.json(); } } catch {}
  }
  throw new Error(`could not load the data from ${urls.join(', ')}`);
}
const data = await loadData();

/** Ask the CLI (Claude Code by default, or AI_CMD) with the prompt on stdin. → { text, model } */
async function ask(prompt) {
  if (process.env.AI_CMD) return { model: process.env.AI_LABEL || process.env.AI_CMD.split(/\s/)[0], text: await run('sh', ['-c', process.env.AI_CMD], prompt) };
  // Claude Code in print mode: no tools needed, the whole input is in the prompt.
  const argv = ['-p', '--output-format', 'json'];
  if (process.env.CLAUDE_MODEL) argv.push('--model', process.env.CLAUDE_MODEL);
  const res = JSON.parse(await run('claude', argv, prompt, { cwd: process.env.TMPDIR || '/tmp' }));
  if (res.is_error) throw new Error(`claude: ${res.result || res.subtype}`);
  return { text: res.result, model: `Claude Code${res.modelUsage ? ` (${Object.keys(res.modelUsage).join(', ')})` : ''}` };
}

const changed = [];

// ---- 1. Summary ----
async function summary() {
  const key = inputKey(data);
  let prev = null;
  try { prev = JSON.parse(await readFile(out, 'utf8')); } catch {}
  if (!args.has('--force') && prev?.key === key && Date.now() - Date.parse(prev.generated) < MAX_AGE_H * 36e5) {
    console.log(`Summary: inputs unchanged since ${prev.generated}; skipped (use --force to run anyway).`);
    return;
  }
  const prompt = `${SYSTEM}

Answer with one JSON object only (no prose before or after, no code fence) that follows this JSON Schema:
${JSON.stringify(SCHEMA)}

The data (data generated ${data.generated}):
${JSON.stringify(summaryInput(data))}`;
  let s, model;
  for (let attempt = 1; ; attempt++) {
    try { const r = await ask(prompt); model = r.model; s = check(extractJson(r.text)); break; }
    catch (e) { if (attempt >= 2) throw e; console.log(`Summary: ${e.message}; trying once more.`); }
  }
  await mkdir(dirname(out), { recursive: true });
  await writeFile(out, JSON.stringify({ summary: s, key, generated: new Date().toISOString(), model, source: 'local', dataGenerated: data.generated }, null, 1) + '\n');
  console.log(`Wrote ${out} (${model}).`);
  changed.push('ai/summary.json');
}

// ---- 2. Chinese translations of the avalanche and mountain-weather text (only paragraphs not yet translated) ----
async function translate() {
  const trOut = join(root, 'ai', 'translations.json');
  let have = {};
  try { have = JSON.parse(await readFile(trOut, 'utf8')).tr || {}; } catch {}
  const all = collectTexts(data);
  const todo = all.filter(x => !have[x.id]);
  if (!todo.length) { console.log(`Translations: all ${all.length} paragraphs already done.`); return; }
  // Batches of about 12,000 characters.
  const batches = [[]];
  let size = 0;
  for (const x of todo) { if (size > 12000) { batches.push([]); size = 0; } batches.at(-1).push(x); size += x.text.length; }
  let model = null, done = 0;
  for (const b of batches) {
    const prompt = `${TRANSLATE_SYSTEM}\n\nInput (id → English):\n${JSON.stringify(Object.fromEntries(b.map(x => [x.id, x.text])))}`;
    try {
      const r = await ask(prompt);
      model = r.model;
      const got = extractJson(r.text);
      for (const x of b) if (typeof got[x.id] === 'string' && got[x.id].trim()) { have[x.id] = got[x.id].trim(); done++; }
    } catch (e) { console.log(`Translations: a batch failed (${e.message}); the rest go on.`); }
  }
  // Keep only what the current page uses.
  const keep = new Set(all.map(x => x.id));
  const trimmed = Object.fromEntries(Object.entries(have).filter(([k]) => keep.has(k)));
  await mkdir(dirname(trOut), { recursive: true });
  await writeFile(trOut, JSON.stringify({ generated: new Date().toISOString(), model, tr: trimmed }, null, 1) + '\n');
  console.log(`Translations: ${done} of ${todo.length} new paragraphs translated (${model}).`);
  changed.push('ai/translations.json');
}

if (!args.has('--no-summary')) await summary();
if (!args.has('--no-translate')) await translate();

if (changed.length && !args.has('--no-push')) {
  const git = (...a) => execFileSync('git', ['-C', root, ...a], { stdio: 'inherit' });
  git('add', ...changed);
  try { git('commit', '-m', `AI summary / translations ${new Date().toISOString().slice(0, 16)}Z (local)`); } catch { console.log('Nothing to commit.'); process.exit(0); }
  git('pull', '--rebase', '--autostash');
  git('push');
  console.log('Pushed: the site rebuilds in a few minutes.');
}
