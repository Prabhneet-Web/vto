import type { Catalog, Makeup, Whole } from './catalog';
import type { Place } from './makeup';
import { cutOf, toOne } from './makeup/cuts';
import { lookOf, type Made, put, reach, type Share, type Shelved, within } from './makeup/wear';
import { lang, rtl, t, type Word } from './words';
import './shelf.css';

// Makeup's shelf, for a shop that sells it (catalog.ts loads this for no other). In two steps, no higher than one row of pills and one of discs: a pill
// for each area of the face, and what the shop has for it in one row, one kind after another, each with its "No …" first. Along the top of the row lie
// the kinds' names, of a kind in ranges the ranges'. Before them all, where the shop has any, whole looks. Beside the name of what is in view, how strongly it is on.

/** The areas, and the kinds of each, as they follow each other: those that the shop has something of. */
const AREAS: [Word, ...Shelved[]][] = [
  ['Looks', 'looks'], ['Lips', 'lips', 'lipliner'], ['Face', 'blush', 'bronzer', 'highlighter', 'contour', 'foundation', 'concealer', 'powder', 'finish'],
  ['Eyes', 'shadow', 'liner', 'kajal', 'mascara'], ['Brows', 'brows'], ['Bindi & gems', 'bindi', 'gems'],
];
const PLACES = AREAS.slice(1).flatMap(([, ...kinds]) => kinds as Place[]);
/** Each kind by its name, and none of it. */
const NAMES: Record<Shelved, [Word, Word]> = {
  looks: ['Looks', 'No look'], lips: ['Lipstick', 'No lipstick'], lipliner: ['Lip liner', 'No lip liner'], blush: ['Blush', 'No blush'], bronzer: ['Bronzer', 'No bronzer'], highlighter: ['Highlighter', 'No highlighter'], contour: ['Contour', 'No contour'], foundation: ['Foundation', 'No foundation'], concealer: ['Concealer', 'No concealer'],
  powder: ['Powder', 'No powder'], finish: ['Skin finish', 'Natural skin'], shadow: ['Eyeshadow', 'No eyeshadow'], liner: ['Eyeliner', 'No eyeliner'], kajal: ['Kajal', 'No kajal'], mascara: ['Mascara', 'No mascara'], brows: ['Brows', 'Natural brows'], bindi: ['Bindi', 'No bindi'], gems: ['Gems', 'No gems'],
};
/** What a disc says in words, where the shades beside it have another: a colour can't. (A skin finish always: its colour is not on the skin.) */
const SAYS: { [P in Place]?: string[] } = { shadow: ['shape', 'finish'], foundation: ['cover'], finish: ['finish'] };
const areaOf = (kind: Shelved) => AREAS.findIndex((a) => a.includes(kind));
const COVERED: Word = 'Strip lashes cover the mascara'; // (it is not drawn under them: scene.ts)

/** All that the shop has, kind by kind (near: what was tried first), and its looks, each with its shades. One without a SKU of its own has a name that no
 * product can have, for the page alone (sku). A look is left out of a cut-down list (?only=) that hasn't all of it. */
export function arranged(c: Catalog, near: (items: Makeup[]) => Makeup[]): (Makeup | Whole)[] {
  const all = PLACES.flatMap((kind) => near((c.makeup as Makeup[]).filter((m) => m.kind === kind)));
  return [...all, ...(c.looks ?? []).flatMap((l) => {
    const wear = l.wear.flatMap((w): Whole['wear'] => all.filter((m) => m.sku === w.sku).map((m) => [m, w.strength]));
    return wear.length < l.wear.length ? [] : [{ sku: l.sku ?? `look ${l.name}`, name: l.names?.[lang]?.name || l.name, kind: 'looks' as const, color: wear[0][0].color, wear }];
  })];
}

/** The page's own (main.ts): how a button is made and a row brought to its chosen one, what is worn, and was last, and what a tap does. */
type Page = {
  card(name: string, color: string | undefined, kind: 'swatch', tap: () => void): HTMLElement;
  button(text: string, tap: () => void): HTMLElement;
  centre(strip: HTMLElement, behavior: ScrollBehavior): void;
  made(): Made;
  last: Made;
  open(kind: Shelved | undefined): void;
  choose(sku: string): void;
  off(kind: Shelved): void;
  /** Another strength: to be drawn. */
  redraw(): void;
};

export function createShelf(makeup: (Makeup | Whole)[], { card, button, centre, made, last, open, choose, off, redraw }: Page) {
  const strip = document.getElementById('makeup')!, pills = document.getElementById('groups')!, names = document.createElement('div');
  const areas = new Map<HTMLElement, Shelved>(); // each with the kind last looked at there
  const sorts: { kind: Shelved; area: HTMLElement; items: (Makeup | Whole)[]; row: HTMLElement; name: HTMLElement }[] = [];
  const isOn = (m: Makeup | Whole) => m === made()[m.kind], press = (b: Element, on: boolean) => b.setAttribute('aria-pressed', String(on));
  /** Where a kind is looked at: with what is worn of it, or was last. */
  const sortOf = (kind: Shelved) => {
    const own = sorts.filter((s) => s.kind === kind);
    return own.find((s) => s.items.includes((made()[kind] ?? last[kind])!)) ?? own[0];
  };
  const titleOf = (m: Makeup | Whole) => {
    if (m.kind === 'looks') return m.name;
    const range = m.group ?? t(NAMES[m.kind][0]);
    return m.name.toLowerCase().includes(range.toLowerCase()) ? m.name : `${range} · ${m.name}`;
  };
  /** What is worn is said on its name and, by name, on its area, with a dot of its shade: many things may be on. */
  const sign = (b: HTMLElement, worn?: Makeup | Whole, name = b.textContent!) => {
    b.setAttribute('aria-label', worn ? t('{name}, on your face', name) : b.textContent!);
    b.style.setProperty('--shade', worn?.color ?? '');
  };
  /** A shade's button: its colour (or two), and in a word what that can't say (SAYS): its shape. A dot is drawn as large as it is worn. A look's: its first three
   * colours, and its name; a tap on the one in use takes it off. */
  const disc = (m: Makeup | Whole, _: number, row: (Makeup | Whole)[]) => {
    if (m.kind === 'looks') {
      const b = card(m.name, undefined, 'swatch', () => (isOn(m) ? off('looks') : choose(m.sku))), colours = m.wear.slice(0, 3).map(([p]) => p.color);
      b.classList.add('look');
      b.style.setProperty('--colours', `conic-gradient(${colours.map((c, i) => `${c} ${i / colours.length}turn ${(i + 1) / colours.length}turn`)})`);
      return b;
    }
    const b = card(m.name, m.color, 'swatch', () => choose(m.sku)), of = (o: object, what: string) => (o as Record<string, string | undefined>)[what];
    const says = (SAYS[m.kind] ?? ['shape']).flatMap((what) => (m.kind === 'finish' || row.some((o) => of(o, what) !== of(m, what)) ? (of(m, what) ?? []) : []));
    if ('color2' in m && m.color2) b.style.setProperty('--colours', `linear-gradient(90deg, ${m.color} 50%, ${m.color2} 50%)`);
    if ('size' in m && m.shape === 'dot') b.style.setProperty('--dot', `${Math.min(87.5, 8 * m.size!)}%`);
    else if (says.length) {
      const tag = document.createElement('small'), [red, green, blue] = [1, 3, 5].map((i) => parseInt(m.color.slice(i, i + 2), 16));
      tag.append(says.map((s) => t((s[0].toUpperCase() + s.slice(1)) as Word)).join('\n')); // (each has its word: words.test.ts)
      tag.style.color = 0.3 * red + 0.59 * green + 0.11 * blue > 118 ? '#000' : '#fff';
      b.prepend(tag);
    }
    return b;
  };

  // An area opens the kind last looked at there, and puts nothing on: it has several. A name goes to its own, and puts the first shade on where none is.
  for (const [name, ...all] of AREAS) {
    const kinds = all.filter((kind) => makeup.some((m) => m.kind === kind));
    if (!kinds.length) continue;
    const area = button(t(kinds.length < 2 && all.length > 1 && kinds[0] !== 'lips' ? NAMES[kinds[0]][0] : name), () => open(areas.get(area)));
    areas.set(area, kinds[0]);
    for (const kind of kinds) {
      const own = makeup.filter((m) => m.kind === kind), ranged = own.every((m) => m.group);
      for (const name of new Set(own.map((m) => (ranged ? m.group! : t(NAMES[kind][0]))))) {
        const items = ranged ? own.filter((m) => m.group === name) : own, row = document.createElement('div');
        row.setAttribute('role', 'group');
        row.setAttribute('aria-label', name);
        row.append(card(t(NAMES[kind][1]), undefined, 'swatch', () => off(kind)), ...items.map(disc));
        sorts.push({ kind, area, items, row, name: button(name, () => (items.some(isOn) ? open(kind) : choose(items[0].sku))) });
      }
    }
  }
  pills.append(...areas.keys());
  names.id = 'sorts';
  names.className = 'chips';
  names.setAttribute('role', 'group');
  names.setAttribute('aria-label', t('Kind'));
  names.append(...sorts.map((s) => s.name));
  pills.after(names);
  strip.append(...sorts.map((s) => s.row));

  // How strongly the kind in view is laid on, from the shop's own: beside its name, as a lens's (index.html #intensity, which stays that one's). Its track is the shade,
  // from a breath of it to all. The shopper's setting stays with the kind, whatever shade of it comes next (wear.ts Share).
  const share: Share = {}, slider = document.createElement('input');
  Object.assign(slider, { id: 'strength', type: 'range', hidden: true });
  slider.oninput = () => {
    share[kept] = Number(slider.value);
    slider.setAttribute('aria-valuetext', `${slider.value}%`);
    redraw();
  };
  let kept = ''; // the name its setting has
  document.getElementById('info')!.append(slider);
  const showStrength = (on: boolean, place: Shelved, lash: boolean) => {
    const to = on && !(place === 'mascara' && lash) ? reach(made(), place) : undefined;
    slider.hidden = !to;
    if (!to) return;
    kept = to.kept;
    Object.assign(slider, { min: to.min, max: to.max, value: within(share[kept], to) });
    slider.style.setProperty('--shade', made()[place]!.color);
    slider.setAttribute('aria-label', t('{name}: how strong', t(NAMES[place][0])));
    slider.setAttribute('aria-valuetext', `${slider.value}%`);
  };

  // A finger along the row: what it has come to is marked among the names (the first at the row's start, the last at its end). Not as the row goes by
  // itself to what was tapped.
  let byHand = false;
  strip.onpointerdown = strip.onwheel = () => (byHand = true);
  strip.onscroll = () => {
    const all = strip.getBoundingClientRect(), x = (all.width * Math.abs(strip.scrollLeft)) / (strip.scrollWidth - strip.clientWidth) - 20;
    const at = byHand && sorts.find(({ row }) => {
      const r = row.getBoundingClientRect();
      return !row.hidden && (rtl ? all.right - r.left : r.right - all.left) >= x;
    });
    if (!at || at.name.getAttribute('aria-pressed') === 'true') return;
    for (const { name } of sorts) press(name, name === at.name);
    centre(names, 'smooth');
  };

  const sold = (which: (area: number) => boolean) => makeup.some((m) => which(areaOf(m.kind)));
  const changed = () => made().under && !made().looks; // a look of which the shopper has changed something
  return {
    sold: { lips: sold((a) => a === 1), skin: sold((a) => a === 2), eyes: sold((a) => a > 2) },
    COVERED,
    /** Opened at a kind, or away; only: in Compare, which is of that kind. */
    show(on: boolean, place: Shelved, only: boolean, lash: boolean) {
      byHand = false;
      showStrength(on, place, lash);
      const here = sortOf(place);
      if (here) areas.set(here.area, place); // (none: not sold, and nothing of makeup asked for yet)
      for (const area of areas.keys()) {
        area.hidden = !on || only;
        press(area, area === here?.area);
        const worn = AREAS.flatMap(([, ...kinds]) => kinds).flatMap((kind) => made()[kind] ?? []).filter((m) => sorts.some((s) => s.area === area && s.items.includes(m)));
        sign(area, worn[0], `${area.textContent}: ${worn.map(titleOf).join(t(' and '))}`);
      }
      for (const s of sorts) {
        const away = !on || (only ? s.kind !== place : s.area !== here?.area), none = !made()[s.kind] && s === sortOf(s.kind) && !(s.kind === 'looks' && changed()); // (of a kind in ranges one "No …" is marked)
        s.name.hidden = s.row.hidden = away;
        press(s.name, s === here);
        sign(s.name, s.items.find(isOn));
        s.row.toggleAttribute('data-here', s === here);
        s.row.querySelectorAll('button').forEach((b, i) => ((b.hidden = away), press(b, i ? isOn(s.items[i - 1]) : none)));
      }
      names.hidden = !on || sorts.length === areas.size; // (one in each area: its pill says enough)
    },
    /** Its range's name is in sight. */
    marked: (m: Makeup | Whole) => getComputedStyle(names).display !== 'none' && sorts.some((s) => s.items.includes(m) && s.name.textContent === m.group),
    none: (kind: Shelved) => t(kind === 'looks' && changed() ? 'Your own look' : NAMES[kind][1]),
    /** Beside its name: the shop's own words. */
    note: (kind: Shelved, lash: boolean) => (kind === 'mascara' && lash && made()[kind] ? t(COVERED) : made()[kind]?.best),
    /** The SKU of what is in view, for the cart: none of a look that the shop sells by its pieces only (arranged). */
    sku: (kind: Shelved) => [made()[kind]?.sku].find((s) => !s?.includes(' ')),
    /** What is worn, by name: a whole look by its own, each other shade with its range, or with its kind where it has none ("Rose" may be a lipstick, a blush or both).
     * Mascara isn't seen under strip lashes. */
    named: (made: Made, lash: boolean) => [
      ...(made.looks ? [made.looks.name] : []),
      ...PLACES.flatMap((kind) => (made[kind] && !(kind === 'mascara' && lash) && !made.looks?.wear.some(([p]) => p === made[kind]) ? titleOf(made[kind]) : [])),
    ],
    put,
    lookOf: (made: Made) => lookOf(made, share),
    /** What is looked at: with what is for the lips the mouth (1); with what goes on the face, and a whole look, half as far down, between the eyes and it (2); else the eyes (0). */
    lower: (kind: Shelved) => [2, 1, 2][areaOf(kind)] ?? 0,
    /** (Not of a look the shopper has changed: a section has one of the shop's, or none.) */
    cutOf: (kind: Shelved, large: Parameters<typeof cutOf>[1]) => (kind === 'looks' && changed() ? { ...cutOf(kind, large), least: Infinity } : cutOf(kind, large)),
    toOne,
  };
}
export type Shelf = ReturnType<typeof createShelf>;
