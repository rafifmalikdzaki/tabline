import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';

const forbiddenPatterns = [
  /co-authored-by:.*\b(claude|anthropic|openai|chatgpt|copilot|gemini|cursor|ai|bot)\b/i,
  /\bgenerated (by|with) (ai|claude|chatgpt|gpt|gemini|copilot|an llm)\b/i,
  /\bcreated (by|with) (ai|claude|chatgpt|gpt|gemini|copilot|an llm)\b/i,
  /\bbuilt with (claude|chatgpt|gemini|copilot)\b/i,
  /\bai-generated\b/i,
  /\bwritten by an? ai\b/i,
];

const files = execFileSync('git', ['ls-files'], { encoding: 'utf8' })
  .split('\n')
  .map((line) => line.trim())
  .filter((line) => line.length > 0 && line !== 'scripts/check-attribution.mjs');

const findings = [];

for (const file of files) {
  let content = '';
  try {
    content = readFileSync(file, 'utf8');
  } catch {
    continue;
  }

  const lines = content.split('\n');
  lines.forEach((line, index) => {
    for (const pattern of forbiddenPatterns) {
      if (pattern.test(line)) {
        findings.push(`${file}:${index + 1}: ${line.trim()}`);
      }
    }
  });
}

try {
  const commitLog = execFileSync('git', ['log', '--format=%H %B'], { encoding: 'utf8' });
  const commitLines = commitLog.split('\n');
  commitLines.forEach((line, index) => {
    for (const pattern of forbiddenPatterns) {
      if (pattern.test(line)) {
        findings.push(`git-log:${index + 1}: ${line.trim()}`);
      }
    }
  });
} catch {
  // No commits yet.
}

if (findings.length > 0) {
  console.error('Attribution check failed:');
  for (const finding of findings) {
    console.error(`  - ${finding}`);
  }
  process.exit(1);
}

console.log(`Attribution check passed (${files.length} tracked files scanned).`);
