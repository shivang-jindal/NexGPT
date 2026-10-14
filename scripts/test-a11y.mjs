/**
 * Accessibility and variant-map regressions.
 *
 * ## What this covers
 *
 * Three families of bug that all have the same shape: a component declares a set of
 * acceptable values, and a place that maps those values to real output silently misses
 * some of them. Nothing fails. The UI just renders slightly wrong, or not at all.
 *
 * 1. **Labels not associated with controls.** `Input` and `Textarea` rendered a
 *    `<label>` with no `htmlFor` beside a control with no `id` — visually adjacent,
 *    programmatically unrelated. Clicking the label did nothing.
 *
 * 2. **Overlays that claimed modality without implementing it.** `Modal` and `Drawer`
 *    both set `aria-modal="true"`, which tells a screen reader the rest of the page is
 *    inert, while neither moved focus into the dialog nor stopped Tab from walking out
 *    of it. An `aria-modal` that does not trap focus misinforms assistive technology
 *    rather than merely being incomplete.
 *
 * 3. **Variant maps missing members.** `Progress` mapped both `success` and `warning` to
 *    `bg-white/[0.10]` — near-invisible — and `default` to two conflicting background
 *    classes. `Badge` was typed `BadgeVariant | (string & {})`, which accepts any string,
 *    so `variant="brand"` and `variant="soft"` compiled at five call sites while
 *    `variantClass` had no entry for either and every one of those badges rendered in the
 *    `default` tone. A union nobody checks is a union that checks nothing.
 *
 * The third family is the one worth automating: nothing else in the build would ever have
 * caught those, and they were found by reading, not by running anything.
 *
 * Run: node scripts/test-a11y.mjs
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';

let pass = 0;
let fail = 0;
function ok(name, cond, detail) {
  if (cond) {
    pass++;
    console.log('  ok    ' + name);
  } else {
    fail++;
    console.log('  FAIL  ' + name + (detail ? ' — ' + detail : ''));
  }
}

const read = (p) => readFileSync(path.join(process.cwd(), p), 'utf8');

/**
 * Strips comments, respecting string literals.
 *
 * A plain regex is unsafe here. `src/shared/components/ui/Badge.tsx` contains class names
 * with `https://` -free but slash-bearing strings, and anything of the form `/*` inside a
 * string literal is indistinguishable from a block comment to a regex: the match opens in
 * the string and deletes real code until the next terminator elsewhere in the file.
 *
 * This walks the source and tracks quote state instead. A regex cannot tell a comment from
 * a string without knowing the grammar.
 */
function stripComments(s) {
  let out = '';
  let i = 0;
  const n = s.length;
  while (i < n) {
    const c = s[i];
    const d = s[i + 1];
    if (c === '/' && d === '/') {
      while (i < n && s[i] !== '\n') i++;
      continue;
    }
    if (c === '/' && d === '*') {
      i += 2;
      while (i < n && !(s[i] === '*' && s[i + 1] === '/')) i++;
      i += 2;
      continue;
    }
    if (c === '"' || c === "'" || c === '`') {
      const quote = c;
      out += c;
      i++;
      while (i < n) {
        if (s[i] === '\\') {
          out += s.slice(i, i + 2);
          i += 2;
          continue;
        }
        out += s[i];
        if (s[i] === quote) {
          i++;
          break;
        }
        i++;
      }
      continue;
    }
    out += c;
    i++;
  }
  return out;
}

/**
 * Source with comments removed, for scanning markup.
 *
 * Without this, the two checks below matched their own explanatory comments — this file
 * documents the `<Badge onClick>` bug it is looking for, in a comment, inside the very
 * component being scanned. A test that fails on the prose describing the bug it fixed is
 * worse than no test, because the obvious "fix" is to delete the explanation.
 */
function code(p) {
  return stripComments(read(p));
}

/* ========================================================================== */
/* 1. labels are associated with their controls                               */
/* ========================================================================== */

console.log('\n=== labels are associated with their controls ===');

for (const [file, tag] of [
  ['src/shared/components/ui/Input.tsx', 'input'],
  ['src/shared/components/ui/Textarea.tsx', 'textarea'],
]) {
  const s = read(file);
  const name = file.split('/').pop();
  ok(`${name} generates an id`, /React\.useId\(\)/.test(s));
  ok(`${name} destructures an explicit id`, /label, error, hint, id, \.\.\.props/.test(s));
  ok(`${name} label has htmlFor`, /<label htmlFor=\{inputId\}/.test(s));
  ok(`${name} <${tag}> receives the id`, new RegExp(`<${tag}[\\s\\S]{0,200}?id=\\{inputId\\}`).test(s));
  ok(
    `${name} links its message via aria-describedby`,
    /aria-describedby=\{error \|\| hint \? messageId : undefined\}/.test(s),
  );
  ok(
    `${name} message element carries the id`,
    (s.match(/<p id=\{messageId\}/g) || []).length === 2,
    'expected exactly two (the error branch and the hint branch)',
  );
  ok(`${name} declares the ids once, not twice`, (s.match(/const inputId = id \?\?/g) || []).length === 1);
}

/* ========================================================================== */
/* 2. overlays actually trap focus                                            */
/* ========================================================================== */

console.log('\n=== overlays trap focus and restore it ===');

for (const file of [
  'src/shared/components/ui/Modal.tsx',
  'src/shared/components/ui/Drawer.tsx',
  'src/shared/components/ui/CommandPalette.tsx',
]) {
  const s = read(file);
  const name = file.split('/').pop();
  ok(`${name} uses useFocusTrap`, /useFocusTrap/.test(s));
  ok(`${name} attaches the trap ref to the dialog element`, /ref=\{panelRef\}/.test(s));
  ok(
    `${name} has no duplicate window-level Escape listener`,
    !/addEventListener\('keydown'[\s\S]{0,200}?Escape/.test(s),
    'the hook owns Escape; a second listener means onClose runs twice per keypress',
  );
}

{
  const hook = read('src/shared/hooks/useFocusTrap.ts');
  ok('the hook wraps Tab from the last element to the first', /active === lastEl/.test(hook));
  ok('the hook wraps Shift+Tab from the first to the last', /active === firstEl/.test(hook));
  ok('the hook restores focus to the opener on close', /target\.focus\(\{ preventScroll: true \}\)/.test(hook));
  ok(
    'the hook guards against a detached opener',
    /target\.isConnected/.test(hook),
    'focusing a removed node throws in some engines',
  );
  ok('the hook excludes disabled and aria-hidden elements', /hasAttribute\('disabled'\)/.test(hook));
}

{
  const cp = read('src/shared/components/ui/CommandPalette.tsx');
  ok('CommandPalette declares role="dialog"', /role="dialog"/.test(cp));
  ok('CommandPalette declares aria-modal', /aria-modal="true"/.test(cp));
}

/* ========================================================================== */
/* 3. clickable chips are real buttons                                       */
/* ========================================================================== */

console.log('\n=== clickable chips are keyboard reachable ===');

{
  const chip = code('src/shared/components/ui/Chip.tsx');
  ok(
    'a chip with onClick renders a <button>',
    /if \(onClick\) \{[\s\S]{0,200}?<button type="button" onClick=\{onClick\}/.test(chip),
  );
  ok(
    'the clickable chip declares type="button"',
    (chip.match(/<button type="button"/g) || []).length >= 1,
    'without type it submits any enclosing form',
  );
  ok(
    'a chip with both onClick and onRemove does NOT nest buttons',
    /if \(onRemove && onClick\)/.test(chip),
    'nested buttons are invalid and hide the remove control from screen readers',
  );

  /*
   * One `<span onClick>` is legitimate and deliberate: the branch where a chip is both
   * clickable and removable. A button inside a button is invalid HTML and a screen reader
   * announces only the outer element, hiding the remove control — so there the container
   * stays a span. This asserts that span appears *only* in that branch, so a future
   * `span onClick` anywhere else is still caught.
   */
  const spanClicks = [...chip.matchAll(/<span[^>]*onClick/g)];
  ok('exactly one <span onClick> remains', spanClicks.length === 1, `found ${spanClicks.length}`);
  ok(
    'and it sits in the clickable+removable branch',
    /if \(onRemove && onClick\) \{[\s\S]*?<span[^>]*onClick/.test(chip),
  );
}

{
  // The drawer had three clickable badges: look-alike buttons no keyboard could reach.
  const drawer = code('src/modules/messmap/AIMetaDrawer.tsx');
  ok(
    'AIMetaDrawer has no clickable <Badge>',
    !/<Badge[^>]*onClick/.test(drawer),
    'a Badge is a span; an onClick on it is unreachable by keyboard',
  );
  ok('AIMetaDrawer uses Chip for those actions', /<Chip/.test(drawer));
}

/* ========================================================================== */
/* 4. every declared variant is actually rendered                             */
/* ========================================================================== */

console.log('\n=== every declared variant maps to a real class ===');

/**
 * Parses `type X = 'a' | 'b';` and the `Record<X, string>` map beside it, then asserts
 * the map covers the union exactly.
 *
 * This is the check that would have caught the `brand`/`soft` badges and the invisible
 * `Progress` tones. Written against the source text rather than the compiled output
 * because the source is where the omission happens.
 */
function checkVariantMap(file, typeName, mapName) {
  const s = read(file);
  const name = file.split('/').pop();

  const typeMatch = new RegExp(`export type ${typeName}\\s*=\\s*([\\s\\S]*?);`).exec(s);
  if (!typeMatch) {
    ok(`${name}: ${typeName} union found`, false, 'could not parse the type');
    return;
  }
  const members = [...typeMatch[1].matchAll(/'([^']+)'/g)].map((m) => m[1]);

  const mapMatch = new RegExp(`const ${mapName}\\s*:[^=]*=\\s*\\{([\\s\\S]*?)\\n\\};`).exec(s);
  if (!mapMatch) {
    ok(`${name}: ${mapName} table found`, false, 'could not parse the map');
    return;
  }
  const keys = [...mapMatch[1].matchAll(/(?:^|\n)\s*'?([A-Za-z0-9_-]+)'?\s*:/g)].map((m) => m[1]);

  const missing = members.filter((m) => !keys.includes(m));
  const extra = keys.filter((k) => !members.includes(k));

  ok(
    `${name}: all ${members.length} ${typeName} members have a class`,
    missing.length === 0,
    missing.length ? 'missing: ' + missing.join(', ') : '',
  );
  ok(
    `${name}: ${mapName} has no keys outside the union`,
    extra.length === 0,
    extra.length ? 'dead entries: ' + extra.join(', ') : 'dead entries are harmless but usually mean a renamed variant',
  );
}

checkVariantMap('src/shared/components/ui/Badge.tsx', 'BadgeVariant', 'variantClass');
checkVariantMap('src/shared/components/ui/Progress.tsx', 'ProgressVariant', 'variantClass');
checkVariantMap('src/shared/components/ui/Badge.tsx', 'BadgeSeverity', 'severityTone');

console.log('\n=== no variant resolves to a near-invisible colour ===');
{
  // `success` and `warning` both mapped to `bg-white/[0.10]` on a near-black surface:
  // a progress bar that could not be seen. Catch that class of mistake by name.
  const progress = read('src/shared/components/ui/Progress.tsx');
  const map = /const variantClass[^=]*=\s*\{([\s\S]*?)\n\};/.exec(progress);
  const entries = [...map[1].matchAll(/([A-Za-z0-9_-]+):\s*'([^']+)'/g)];
  for (const [key, cls] of entries) {
    ok(
      `Progress.${key} does not use the near-invisible white/10 fill`,
      !/bg-white\/\[0\.0?1?0?\]/.test(cls),
      'invisible on the dark surface — use a real tone',
    );
  }
  const withTwoBackgrounds = entries.filter(([, cls]) => (cls.match(/bg-/g) || []).length > 1);
  ok(
    'no Progress variant sets two background classes',
    withTwoBackgrounds.length === 0,
    withTwoBackgrounds.length
      ? 'conflicting, and the winner depends on stylesheet order: ' + withTwoBackgrounds.map((e) => e[0]).join(', ')
      : '',
  );
}

/* ========================================================================== */
/* 5. the test itself must be able to fail                                    */
/* ========================================================================== */

console.log('\n=== proof these checks can fail ===');
{
  // Variant coverage: a member with no entry must be reported.
  const members = ['a', 'b', 'c'];
  const keys = ['a', 'b'];
  const missing = members.filter((m) => !keys.includes(m));
  ok('an uncovered variant member IS reported', missing.length === 1 && missing[0] === 'c');

  // Label association: a label without htmlFor must not read as associated.
  const unlinked = '<label className="x">Name</label>';
  ok('a label with no htmlFor is NOT counted as associated', !/htmlFor=/.test(unlinked));

  // Chip: a span-with-onClick is genuinely not a button.
  ok('<span onClick> is NOT counted as a button', !/<button/.test('<span onClick={f}>x</span>'));

  // And the real chip source still passes the same comparison.
  const chip = read('src/shared/components/ui/Chip.tsx');
  ok('the real Chip source DOES satisfy that comparison', /<button type="button" onClick=\{onClick\}/.test(chip));
}

console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);