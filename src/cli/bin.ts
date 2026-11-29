// The command line's entry point: runs it with the process's arguments and exits with its code.
import { run } from './main';

// (output piped into a program that stops reading, such as `head`, ends the run quietly)
process.stdout.on('error', (e: NodeJS.ErrnoException) => { if (e.code === 'EPIPE') process.exit(0); throw e; });

run(process.argv.slice(2)).then((code) => { process.exitCode = code; }, (e) => {
  process.stderr.write(String(e?.stack ?? e) + '\n');
  process.exitCode = 1;
});
