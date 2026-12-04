// Vitest's settings: the app's (vite.config.ts, with its test block) plus the sequencer that splits
// the Checks workflow's test parts (--shard) by each file's time (tests/setup/timed-sequencer.ts).
// It lives here, not in vite.config.ts, so building or serving the app never loads tests/.
import { defineConfig, mergeConfig } from 'vitest/config';
import viteConfig from './vite.config';
import TimedSequencer from './tests/setup/timed-sequencer';

export default mergeConfig(viteConfig, defineConfig({ test: { sequence: { sequencer: TimedSequencer } } }));
