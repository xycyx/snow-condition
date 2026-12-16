#!/usr/bin/env node
// AI summary on your own computer, with the Claude Code (or another) CLI you are already signed in to:
// no API key on GitHub. It downloads the site's latest data, asks the CLI for the summary as JSON,
// writes ai/summary.json and pushes it. The push starts the site's build, which shows the summary
// (build-data.mjs reads ai/summary.json while it is less than 12 hours old).
//
//   node scripts/local-summary.mjs              # Claude Code: `claude -p`
//   node scripts/local-summary.mjs --force      # even if the inputs did not change
//   node scripts/local-summary.mjs --no-push    # write the file only
//   AI_CMD='copilot -p "$(cat)"' node scripts/local-summary.mjs   # any CLI: prompt on stdin, answer on stdout
//
// Run it from your clone of the repository. Schedule it with cron or launchd (see README).
import { spawn, execFileSync } from 'node:child_process';
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { SYSTEM, SCHEMA, summaryInput, inputKey } from './ai-summary.mjs';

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
  return s;
}

const base = siteUrl();
const data = await (await fetch(`${base}/data/latest.json`)).json();
const key = inputKey(data);
let prev = null;
try { prev = JSON.parse(await readFile(out, 'utf8')); } catch {}
if (!args.has('--force') && prev?.key === key && Date.now() - Date.parse(prev.generated) < MAX_AGE_H * 36e5) {
  console.log(`Inputs unchanged since ${prev.generated}; nothing to do (use --force to run anyway).`);
  process.exit(0);
}

const prompt = `${SYSTEM}

Answer with one JSON object only (no prose before or after, no code fence) that follows this JSON Schema:
${JSON.stringify(SCHEMA)}

The data (data generated ${data.generated}):
${JSON.stringify(summaryInput(data))}`;

let text, model;
if (process.env.AI_CMD) {
  model = process.env.AI_LABEL || process.env.AI_CMD.split(/\s/)[0];
  text = await run('sh', ['-c', process.env.AI_CMD], prompt);
} else {
  // Claude Code in print mode: no tools needed, the whole input is in the prompt.
  const argv = ['-p', '--output-format', 'json'];
  if (process.env.CLAUDE_MODEL) argv.push('--model', process.env.CLAUDE_MODEL);
  const res = JSON.parse(await run('claude', argv, prompt, { cwd: process.env.TMPDIR || '/tmp' }));
  if (res.is_error) throw new Error(`claude: ${res.result || res.subtype}`);
  text = res.result;
  model = `Claude Code${res.modelUsage ? ` (${Object.keys(res.modelUsage).join(', ')})` : ''}`;
}
const summary = check(extractJson(text));
await mkdir(dirname(out), { recursive: true });
await writeFile(out, JSON.stringify({ summary, key, generated: new Date().toISOString(), model, source: 'local', dataGenerated: data.generated }, null, 1) + '\n');
console.log(`Wrote ${out} (${model}).`);

if (!args.has('--no-push')) {
  const git = (...a) => execFileSync('git', ['-C', root, ...a], { stdio: 'inherit' });
  git('add', 'ai/summary.json');
  try { git('commit', '-m', `AI summary ${new Date().toISOString().slice(0, 16)}Z (local)`); } catch { console.log('Nothing to commit.'); process.exit(0); }
  git('pull', '--rebase', '--autostash');
  git('push');
  console.log('Pushed: the site rebuilds in a few minutes.');
}
