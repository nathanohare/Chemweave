// @vitest-environment jsdom
//
// Canvas toolbox buttons get the full can-run check, and every "i" pins (coordinators #797, from #678).

import { describe, expect, it } from 'vitest';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { upgradeInfoIcons } from '../src/ui/info-tip';
import { fullCheckButton } from '../src/ui/can-run';

describe('an "i" written as HTML', () => {
  it('becomes a full one: no browser tooltip, and a click pins its tip open', () => {
    const host = document.createElement('div');
    host.innerHTML = '<summary>NMR <span class="info-icon small" tabindex="0" role="img" title="What it says" aria-label="About it">i</span></summary>';
    document.body.append(host);
    upgradeInfoIcons(host);
    const i = host.querySelector<HTMLElement>('.info-icon')!;
    expect(i.hasAttribute('title')).toBe(false);
    expect(i.dataset.tip).toBe('What it says');
    expect(i.classList.contains('small')).toBe(true);
    expect(i.getAttribute('aria-label')).toBe('About it');
    i.click();
    expect(i.getAttribute('aria-expanded')).toBe('true');
    expect(document.querySelector('.info-pop')?.textContent).toBe('What it says');
    host.remove();
  });

  it('is made full wherever the app writes one as HTML', () => {
    const files: string[] = [];
    const walk = (d: string) => { for (const f of readdirSync(d)) { const p = join(d, f); if (statSync(p).isDirectory()) walk(p); else if (p.endsWith('.ts')) files.push(p); } };
    walk('src');
    for (const f of files) {
      const src = readFileSync(f, 'utf8');
      if (!/class="info-icon[^"]*"[^>]*title=/.test(src)) continue;
      expect(src, f).toMatch(/upgradeInfoIcons\(/);
    }
  });
});

describe('the costly can-run check (Check Balance, Stoichiometry Table)', () => {
  it('is made for toolbox buttons, ribbon menus and the menu bar’s menus, and on keyboard focus too', () => {
    for (const cls of ['toolbox', 'rb-fly-menu', 'menu']) for (const cmd of ['check-balance', 'stoichiometry-table', 'arrange-row', 'arrange-column', 'arrange-grid']) {
      document.body.innerHTML = `<div class="${cls}"><button data-cmd="${cmd}"><span>x</span></button><button data-cmd="copy"></button></div><button data-cmd="${cmd}"></button>`;
      const [b, other, loose] = document.querySelectorAll('button');
      expect(fullCheckButton(b.firstChild), `${cls} ${cmd}`).toBe(b);
      expect(fullCheckButton(other)).toBeNull();
      expect(fullCheckButton(loose)).toBeNull();
    }
    expect(fullCheckButton(document)).toBeNull();
    const main = readFileSync('src/main.ts', 'utf8');
    expect(main).toMatch(/for \(const ev of \['pointerover', 'focusin'\] as const\) document\.addEventListener\(ev, checkFully, true\)/);
  });
});
