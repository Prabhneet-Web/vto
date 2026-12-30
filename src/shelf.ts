import type { Makeup } from './catalog';
import type { Place } from './makeup';
import { cutOf, toOne } from './makeup/cuts';
import { rtl, t, type Word } from './words';
import './shelf.css';

// Makeup's shelf, for a shop that sells it (catalog.ts loads this for no other). In two steps, no higher than one row of pills and one of discs: a pill
// for each area of the face, and what the shop has for it in one row, one kind after another, each with its "No …" first. Along the top of the row lie
// the kinds' names, of a kind in ranges the ranges'.

/** The areas, and the kinds of each, as they follow each other. */
const AREAS: [Word, ...Place[]][] = [
  ['Lips', 'lips', 'lipliner'], ['Face', 'blush', 'bronzer', 'highlighter', 'contour', 'concealer', 'foundation', 'powder', 'finish'], ['Eyes', 'liner', 'kajal', 'mascara'], ['Brows', 'brows'], ['Bindi & gems', 'bindi', 'gems'],
];
export const PLACES = AREAS.flatMap(([, ...kinds]) => kinds);
/** Each kind by its name, and none of it. */
const NAMES: Record<Place, [Word, Word]> = {
  lips: ['Lipstick', 'No lipstick'], lipliner: ['Lip liner', 'No lip liner'], foundation: ['Foundation', 'No foundation'], powder: ['Powder', 'No powder'], blush: ['Blush', 'No blush'], bronzer: ['Bronzer', 'No bronzer'], highlighter: ['Highlighter', 'No highlighter'], contour: ['Contour', 'No contour'], concealer: ['Concealer', 'No concealer'], finish: ['Skin finish', 'Natural skin'],
  liner: ['Eyeliner', 'No eyeliner'], kajal: ['Kajal', 'No kajal'], mascara: ['Mascara', 'No mascara'], brows: ['Brows', 'Natural brows'], bindi: ['Bindi', 'No bindi'], gems: ['Gems', 'No gems'],
};
const BARE = '#f3ece6'; // the button of a powder without a colour
const areaOf = (kind: Place) => AREAS.findIndex((a) => a.includes(kind));
const COVERED: Word = 'Strip lashes cover the mascara'; // (it is not drawn under them: scene.ts)

export type Made = { [P in Place]?: Makeup };
/** The page's own (main.ts): how a button is made and a row brought to its chosen one, what is worn, and was last, and what a tap does. */
type Page = {
  card(name: string, color: string | undefined, kind: 'swatch', tap: () => void): HTMLElement;
  button(text: string, tap: () => void): HTMLElement;
  centre(strip: HTMLElement, behavior: ScrollBehavior): void;
  made(): Made;
  last: Made;
  open(kind: Place | undefined): void;
  choose(sku: string): void;
  off(kind: Place): void;
};

export function createShelf(makeup: Makeup[], { card, button, centre, made, last, open, choose, off }: Page) {
  const strip = document.getElementById('makeup')!, pills = document.getElementById('groups')!, names = document.createElement('div');
  const areas = new Map<HTMLElement, Place>(); // each with the kind last looked at there
  const sorts: { kind: Place; area: HTMLElement; items: Makeup[]; row: HTMLElement; name: HTMLElement }[] = [];
  const isOn = (m: Makeup) => m === made()[m.kind], press = (b: Element, on: boolean) => b.setAttribute('aria-pressed', String(on));
  /** Where a kind is looked at: with what is worn of it, or was last. */
  const sortOf = (kind: Place) => {
    const own = sorts.filter((s) => s.kind === kind);
    return own.find((s) => s.items.includes((made()[kind] ?? last[kind])!)) ?? own[0];
  };
  const titleOf = (m: Makeup) => {
    const range = m.group ?? t(NAMES[m.kind][0]);
    return m.name.toLowerCase().includes(range.toLowerCase()) ? m.name : `${range} · ${m.name}`;
  };
  /** What is worn is said on its name and, by name, on its area, with a dot of its shade: many things may be on. */
  const sign = (b: HTMLElement, worn?: Makeup, name = b.textContent!) => {
    b.setAttribute('aria-label', worn ? t('{name}, on your face', name) : b.textContent!);
    b.style.setProperty('--shade', worn?.color ?? '');
  };
  /** A shade's button: its colour, and in a word what that can't say: matte or dewy, and its shape among others. A dot is drawn as large as it is worn. */
  const disc = (m: Makeup, _: number, row: Makeup[]) => {
    const shape = 'shape' in m && m.shape, color = m.color ?? BARE, b = card(m.name, color, 'swatch', () => choose(m.sku));
    const says = m.kind === 'finish' ? m.finish : m.kind === 'foundation' ? row.some((o) => 'cover' in o && o.cover !== m.cover) && m.cover : row.some((o) => 'shape' in o && o.shape !== shape) && shape;
    if (shape === 'dot' && 'size' in m) b.style.setProperty('--dot', `${Math.min(87.5, 8 * m.size!)}%`);
    else if (says) {
      const tag = document.createElement('small'), [red, green, blue] = [1, 3, 5].map((i) => parseInt(color.slice(i, i + 2), 16));
      tag.textContent = t((says[0].toUpperCase() + says.slice(1)) as Word); // (each has its word: words.test.ts)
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
  return {
    sold: { lips: sold((a) => a === 0), skin: sold((a) => a === 1), eyes: sold((a) => a > 1) },
    COVERED,
    /** Opened at a kind, or away; only: in Compare, which is of that kind. */
    show(on: boolean, place: Place, only: boolean) {
      byHand = false;
      const here = sortOf(place);
      if (here) areas.set(here.area, place); // (none: not sold, and nothing of makeup asked for yet)
      for (const area of areas.keys()) {
        area.hidden = !on || only;
        press(area, area === here?.area);
        const worn = PLACES.flatMap((kind) => made()[kind] ?? []).filter((m) => sorts.some((s) => s.area === area && s.items.includes(m)));
        sign(area, worn[0], `${area.textContent}: ${worn.map(titleOf).join(t(' and '))}`);
      }
      for (const s of sorts) {
        const away = !on || (only ? s.kind !== place : s.area !== here?.area), none = !made()[s.kind] && s === sortOf(s.kind); // (of a kind in ranges one "No …" is marked)
        s.name.hidden = s.row.hidden = away;
        press(s.name, s === here);
        sign(s.name, s.items.find(isOn));
        s.row.toggleAttribute('data-here', s === here);
        s.row.querySelectorAll('button').forEach((b, i) => ((b.hidden = away), press(b, i ? isOn(s.items[i - 1]) : none)));
      }
      names.hidden = !on || sorts.length === areas.size; // (one in each area: its pill says enough)
    },
    /** Its range's name is in sight. */
    marked: (m: Makeup) => getComputedStyle(names).display !== 'none' && sorts.some((s) => s.items.includes(m) && s.name.textContent === m.group),
    none: (kind: Place) => t(NAMES[kind][1]),
    /** Beside its name: the shop's words on whom it suits. */
    note: (kind: Place, lash: boolean) => (kind === 'mascara' && lash && made()[kind] ? t(COVERED) : made()[kind]?.best),
    /** What is worn, by name: each shade with its range, or with its kind where it has none ("Rose" may be a lipstick, a blush or both). Mascara isn't seen under strip lashes. */
    named: (made: Made, lash: boolean) => PLACES.flatMap((kind) => (made[kind] && !(kind === 'mascara' && lash) ? titleOf(made[kind]) : [])),
    /** What is looked at: with a lipstick the mouth (1); with what goes on the face half as far down, between the eyes and it (2); else the eyes (0). */
    lower: (kind: Place) => (areaOf(kind) < 2 ? areaOf(kind) + 1 : 0),
    cutOf,
    toOne,
  };
}
export type Shelf = ReturnType<typeof createShelf>;
