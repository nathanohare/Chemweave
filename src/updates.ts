// Updates for the desktop app. Each build of main is published as a GitHub release with a small
// file (latest.json) naming its version and installer. The app reads that file, and if the version
// is newer it offers to download the installer, check its signature against the public key built
// into the app (tauri.conf.json), install it and restart. Nothing is installed without asking.
//
// Two channels: Latest is every build of main, as soon as it is made. Stable is a build that has
// been tried on a real computer first: the Mark Stable workflow (.github/workflows/stable.yml)
// copies that build's latest.json to stable.json on the "stable" release, which Stable reads.

import { isTauri } from '@tauri-apps/api/core';

export interface Release {
  version: string;
  /** What changed, as written in the release on GitHub. */
  notes: string;
  date?: string;
  /**
   * Download, check and install; reports how far the download has got (0 to 1, or null if
   * unknown). `closing` runs once the app is about to close for the installer (after the
   * download, where the download is a step of its own), to tidy up as a normal close does.
   */
  install(progress: (done: number | null) => void, closing?: () => Promise<void>): Promise<void>;
}

/** Which builds to be offered (Edit ▸ Settings ▸ General). */
export type UpdateChannel = 'stable' | 'latest';
export const UPDATE_CHANNELS: { value: UpdateChannel; label: string }[] = [
  { value: 'latest', label: 'Latest: every new version, as soon as it is built' },
  { value: 'stable', label: 'Stable: only versions that have been tested on a real computer' },
];

/** How far along the program is, shown beside its name and version. */
export const STAGE = 'Beta';
export const STAGE_NOTE = 'Chemweave is in beta: it is still being built, new features arrive often, and some features may not work as expected yet. '
  + 'Save your work often, and report any issues with Help ▸ Report a Problem.';

/** Updates only exist for the desktop app; the web version is always the newest. */
export const canUpdate = isTauri();

/** A portable copy: one with a "Chemweave Data" folder next to it, which holds its settings. */
export interface PortableInfo {
  folder: string;
  /** False on a locked or read-only drive: settings are then kept on the computer. */
  writable: boolean;
  /** Windows: updates replace the app in its folder instead of running the installer. */
  updatesInPlace: boolean;
}

let portableAsked: Promise<PortableInfo | null> | null = null;

/** Whether this is a portable copy (null for an installed one, and the web version). */
export function portableInfo(): Promise<PortableInfo | null> {
  if (!canUpdate) return Promise.resolve(null);
  portableAsked ??= import('@tauri-apps/api/core')
    .then(({ invoke }) => invoke<PortableInfo | null>('portable_info'))
    .catch(() => null);
  return portableAsked;
}

/** What latest.json calls the portable Windows app (src-tauri/src/portable.rs). */
export const PORTABLE_TARGET = 'windows-x86_64-portable';

/** The version of the app that is running. */
export async function appVersion(): Promise<string> {
  if (!canUpdate) return 'web';
  const { getVersion } = await import('@tauri-apps/api/app');
  return getVersion();
}

/** There is a newer version, but its installer for this system isn't on the release yet (each system's joins it when ready). */
export class InstallerNotReady extends Error {
  override name = 'InstallerNotReady';
}

/** What update_check fails with then (NO_INSTALLER_YET in src-tauri/src/lib.rs). */
const NO_INSTALLER_YET = 'no-installer-yet';

/** Ask GitHub for a newer version on a channel. Null when this is the newest; throws when GitHub can't be reached, and InstallerNotReady. */
export async function findRelease(channel: UpdateChannel = 'latest'): Promise<Release | null> {
  if (!canUpdate) return null;
  const { invoke } = await import('@tauri-apps/api/core');
  const { Update } = await import('@tauri-apps/plugin-updater');
  const inPlace = (await portableInfo())?.updatesInPlace ?? false;
  // the app's own check (src-tauri/src/lib.rs), which can read either channel; the updater's
  // JavaScript then downloads and installs what it found
  const found = await invoke<ConstructorParameters<typeof Update>[0] | null>('update_check', { channel, target: inPlace ? PORTABLE_TARGET : null })
    .catch((e: unknown) => { throw e === NO_INSTALLER_YET ? new InstallerNotReady('its installer for this computer is not ready yet') : e; });
  if (!found) return null;
  const u = new Update(found);
  return {
    version: u.version,
    notes: (u.body ?? '').trim(),
    date: u.date,
    async install(progress, closing) {
      if (inPlace) {
        // the shell downloads the new app and checks it (with the progress showing, and the app
        // carrying on as it is if that fails), then, once the app has tidied up, swaps it for this
        // one and starts it
        const { Channel } = await import('@tauri-apps/api/core');
        const onProgress = new Channel<number>();
        onProgress.onmessage = (done) => progress(done < 0 ? null : done);
        await invoke('portable_download_update', { channel, onProgress });
        progress(1);
        try {
          await closing?.();
        } catch (e) {
          // (given up: the downloaded app is not kept in memory for nothing)
          await invoke('portable_forget_download').catch(() => {});
          throw e;
        }
        await invoke('portable_install_update');
        return;
      }
      let total = 0, got = 0;
      await u.download((e) => {
        if (e.event === 'Started') { total = e.data.contentLength ?? 0; progress(total ? 0 : null); }
        else if (e.event === 'Progress') { got += e.data.chunkLength; progress(total ? Math.min(1, got / total) : null); }
        else progress(1);
      });
      // downloaded and checked: on Windows the app closes the moment the installer starts
      await closing?.();
      await u.install();
      // Windows closes the app itself to run the installer; elsewhere start the new version
      const { relaunch } = await import('@tauri-apps/plugin-process');
      await relaunch();
    },
  };
}

/** Whether to tell the user about a version found when the app starts (a version they chose to skip isn't). */
export function worthOffering(version: string, skipped: string | null): boolean {
  return version.replace(/^v/, '') !== (skipped ?? '').replace(/^v/, '');
}

/**
 * Text without HTML comments. Removing one can join the pieces of another ("<!<!-- -->-- -->"), so
 * this repeats until nothing changes, and a comment left unclosed runs to the end.
 */
export function withoutComments(text: string): string {
  let s = text;
  for (let prev = ''; prev !== s; ) { prev = s; s = s.replace(/<!--[\s\S]*?-->/g, ''); }
  const open = s.indexOf('<!--');
  return open < 0 ? s : s.slice(0, open);
}

/**
 * A release's notes as plain lines: the Markdown the release workflow writes from changes/ ("### Fixed",
 * "- Undo works. Fixes #12. (#40)") with links made plain text, and without what older releases
 * carried from the merge commit (an empty pull request template, GitHub's "Merge pull request" line,
 * the session and co-author lines).
 */
export function cleanNotes(body: string): string {
  return withoutComments(body)
    .split(/\r?\n## Checklist\b/)[0]
    .split(/\r?\n/)
    .map((l) => l.trim().replace(/\[([^\]]+)\]\([^)]*\)/g, '$1').replace(/\*\*([^*]+)\*\*/g, '$1'))
    .filter((l) => l && !/^(Merge (pull request|branch)\b|Every version: CHANGELOG\.md|Co-Authored-By:|Claude-Session:|🤖 |https:\/\/claude\.ai\/|_Requested by|## What this changes$)/i.test(l))
    .join('\n');
}

/** One line of cleaned notes: a heading for a kind of change ("Fixed"), or one change. */
export function noteLine(line: string): { heading?: string; text?: string } {
  // only the kinds of change are headings; an older release's other headings read as text
  const h = /^#{1,6}\s+(Added|Changed|Fixed|Removed|Under the hood)\s*$/i.exec(line);
  if (h) return { heading: h[1] };
  return { text: line.replace(/^#{1,6}\s+|^[-*]\s+/, '') };
}

/** The first changes in a release's notes, for the small notice (headings left out). */
export function shortNotes(notes: string, lines = 4): string {
  const ls = cleanNotes(notes).split('\n').map(noteLine).filter((l) => l.text).map((l) => l.text!);
  return ls.slice(0, lines).join('\n') + (ls.length > lines ? '\n…' : '');
}

/** Version numbers in order: -1, 0 or 1 (0.1.9 before 0.1.10). */
export function compareVersions(a: string, b: string): number {
  const pa = a.replace(/^v/, '').split(/[.-]/).map((x) => parseInt(x, 10) || 0);
  const pb = b.replace(/^v/, '').split(/[.-]/).map((x) => parseInt(x, 10) || 0);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const d = (pa[i] ?? 0) - (pb[i] ?? 0);
    if (d) return Math.sign(d);
  }
  return 0;
}

/** A release as GitHub's list of releases gives it. */
export interface PublishedRelease { tag_name: string; body?: string | null; draft?: boolean }

/**
 * What changed between the version that ran last and this one, newest first: each release's
 * notes without GitHub's "Merge pull request #… from …" line, for the What's New card.
 */
export function notesSince(releases: readonly PublishedRelease[], before: string, now: string): { version: string; notes: string }[] {
  return releases
    .filter((r) => !r.draft && /^v?\d/.test(r.tag_name) && compareVersions(r.tag_name, before) > 0 && compareVersions(r.tag_name, now) <= 0)
    .sort((a, b) => compareVersions(b.tag_name, a.tag_name))
    .map((r) => ({
      version: r.tag_name.replace(/^v/, ''),
      notes: cleanNotes(r.body ?? ''),
    }))
    .filter((r) => r.notes);
}

/** Help ▸ What's New: the newest `count` versions' notes up to this one (All Release Notes links to the rest; review of F5, R16). */
export function newestNotes(releases: readonly PublishedRelease[], now: string, count = 3): { version: string; notes: string }[] {
  return notesSince(releases, '0', now).slice(0, count);
}

/** The project's releases on GitHub (the newest 30), for What's New. Throws when GitHub can't be reached. */
export async function publishedReleases(): Promise<PublishedRelease[]> {
  const r = await fetch('https://api.github.com/repos/nathanohare/Chemweave/releases?per_page=30', { headers: { Accept: 'application/vnd.github+json' } });
  if (!r.ok) throw new Error(`GitHub said ${r.status}`);
  return r.json();
}

/** Where every release's notes are. */
export const RELEASES_PAGE = 'https://github.com/nathanohare/Chemweave/releases';
