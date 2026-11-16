import { spawn } from 'node:child_process';

const phase = process.argv.find(arg => arg.startsWith('--phase=')) ?? '--phase=after';
for (const [file, extra] of [['contracts.test.mjs', []], ['run.mjs', ['--public']], ['run.mjs', []], ['interactions.mjs', []], ['chat.mjs', []], ['forms.mjs', []]]) {
  const code = await new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [`tools/ui-audit/${file}`, phase, ...extra], { stdio: 'inherit', env: process.env });
    child.once('error', reject);
    child.once('exit', resolve);
  });
  if (code !== 0) process.exit(code ?? 1);
}
