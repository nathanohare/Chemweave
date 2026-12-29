// Vitest's settings: the app's (vite.config.ts, with its test block) plus the sequencer that splits
// the Checks workflow's test parts (--shard) by each file's time (tests/setup/timed-sequencer.ts).
// It lives here, not in vite.config.ts, so building or serving the app never loads tests/.
import { defineConfig, mergeConfig } from 'vitest/config';
import viteConfig from './vite.config.ts';
import TimedSequencer from './tests/setup/timed-sequencer.ts';

// include: only this repository's own tests and benchmarks. A path given to Vitest is matched anywhere in a file's path,
// so without it tests/x.test.ts also runs the copy in a worktree kept inside the folder (.claude/worktrees/).
// (suppressExportGetterWarnings: Vitest 5 warns of its own module loading's cost, which 4 had too without saying)
export default mergeConfig(viteConfig, defineConfig({ test: { include: ['tests/**/*.test.{ts,tsx,mts,js,mjs}'], benchmark: { include: ['bench/**/*.bench.ts'], suppressExportGetterWarnings: true }, sequence: { sequencer: TimedSequencer } } }));
