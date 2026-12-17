/** Run server and client dev servers together (cross-platform, no extra deps). */
import { spawn } from 'node:child_process';

const mode = process.argv[2] === 'memory' ? 'dev:memory' : 'dev';
const procs = [
  ['server', ['run', mode, '-w', 'server']],
  ['client', ['run', 'dev', '-w', 'client']],
].map(([name, args]) => {
  const p = spawn('npm', args, { stdio: ['ignore', 'pipe', 'pipe'], shell: process.platform === 'win32' });
  const tag = name === 'server' ? '\x1b[36m[server]\x1b[0m ' : '\x1b[35m[client]\x1b[0m ';
  const pipe = (stream, out) =>
    stream.on('data', (d) => d.toString().split(/\r?\n/).filter(Boolean).forEach((l) => out.write(tag + l + '\n')));
  pipe(p.stdout, process.stdout);
  pipe(p.stderr, process.stderr);
  p.on('exit', (code) => {
    console.log(`${tag}exited with ${code}`);
    procs.forEach((o) => o !== p && o.kill());
    process.exit(code ?? 0);
  });
  return p;
});

const stop = () => procs.forEach((p) => p.kill());
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
