// The command line's entry point: runs it with the process's arguments and exits with its code.
import { run } from './main';

run(process.argv.slice(2)).then((code) => { process.exitCode = code; }, (e) => {
  process.stderr.write(String(e?.stack ?? e) + '\n');
  process.exitCode = 1;
});
