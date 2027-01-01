/** Run the steps of a level pipeline in order, and stop at the first failure. */
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

export interface Step {
  name: string;
  cmd: string;
  args: string[];
}

/** Project-local `tsx` binary, so a script step runs regardless of how the pipeline was launched. */
const tsx = fileURLToPath(
  new URL(`../node_modules/.bin/tsx${process.platform === 'win32' ? '.cmd' : ''}`, import.meta.url),
);

export const script = (name: string, file: string, ...args: string[]): Step => ({
  name,
  cmd: tsx,
  args: [`scripts/${file}`, ...args],
});

export function runSteps(title: string, steps: readonly Step[]): void {
  // Ensure cargo is reachable even from a shell that hasn't sourced the rustup env (matches the gate).
  const home = process.env.HOME ?? '';
  const env = { ...process.env, PATH: `${home}/.cargo/bin:${process.env.PATH ?? ''}` };
  console.log(`== ${title} ==`);
  for (const [i, step] of steps.entries()) {
    console.log(`\n──────── ${i + 1}/${steps.length}  ${step.name} ────────`);
    const result = spawnSync(step.cmd, step.args, { stdio: 'inherit', env });
    if (result.status !== 0 || result.error) {
      console.error(`\n== FAILED at step ${i + 1} (${step.name}) ==`);
      process.exit(result.status ?? 1);
    }
  }
}
