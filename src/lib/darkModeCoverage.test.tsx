// Mode sombre : une couleur claire ecrite en dur dans un ecran doit avoir son pendant sombre,
// soit dans le pont de `src/index.css`, soit par une variante `dark:` sur le meme element.
// Sans cela, un texte fonce devient illisible sur fond sombre (ou un panneau reste blanc).
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, test } from 'vitest';

const ROOT = join(process.cwd(), 'src');
const LIGHT = /^(bg|text|border|divide|from|to)-(slate|gray|amber|red|teal|sky|green|emerald|blue|indigo|orange|yellow|rose|purple|violet|white|black)(?:-(\d+))?(?:\/\d+)?$/;

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return name === 'dev' || name === 'test' ? [] : files(path);
    return path.endsWith('.tsx') && !path.endsWith('.test.tsx') ? [path] : [];
  });
}

function isLight(token: string): boolean {
  const match = LIGHT.exec(token);
  if (!match) return false;
  const [, prop, color, shadeText] = match;
  const shade = shadeText ? Number(shadeText) : null;
  if (prop === 'bg' || prop === 'from' || prop === 'to') return color === 'white' || (shade !== null && shade <= 200);
  if (prop === 'text') return shade !== null && shade >= 600;
  return shade !== null && shade <= 300;
}

describe('mode sombre', () => {
  test('chaque couleur claire d un ecran a son pendant sombre', () => {
    const css = readFileSync(join(ROOT, 'index.css'), 'utf8');
    const bridged = new Set([...css.matchAll(/\.dark \.((?:hover\\:)?[a-z0-9\-\\/]+)/g)].map((m) => m[1].replace(/\\/g, '')));
    const missing: string[] = [];
    for (const file of files(ROOT)) {
      readFileSync(file, 'utf8').split('\n').forEach((line, index) => {
        for (const [, classes] of line.matchAll(/className=\{?[`"]([^`"]*)[`"]/g)) {
          const tokens = classes.split(/\s+/);
          const darkProps = new Set(tokens.filter((t) => t.startsWith('dark:')).map((t) => t.replace(/^dark:(hover:)?/, '').split('-')[0]));
          for (const token of tokens) {
            if (isLight(token) && !bridged.has(token) && !darkProps.has(token.split('-')[0])) {
              missing.push(`${file.slice(ROOT.length + 1)}:${index + 1} ${token}`);
            }
          }
        }
      });
    }
    expect(missing).toEqual([]);
  });
});
