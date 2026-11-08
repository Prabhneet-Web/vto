// Private seating panel (?tune) for onboarding each frame: adjust the current frame's seating and the lens
// opacity live, then copy the JSON line into data/clients/<id>.json. Loaded only with ?tune (code-split).
import type { Contact, Frame } from './catalog';

type Hooks = { setFit(fit: Frame['fit']): void; setContactOpacity(opacity: number): void; refresh(): void };
const FIELDS = {
  x: { min: -10, max: 10, step: 0.5, unit: 'mm', label: 'Left / right' },
  y: { min: -10, max: 10, step: 0.5, unit: 'mm', label: 'Up / down' },
  z: { min: -10, max: 10, step: 0.5, unit: 'mm', label: 'Forward / back' },
  tilt: { min: 0, max: 15, step: 0.5, unit: '°', label: 'Tilt' },
  opacity: { min: 0.3, max: 1, step: 0.05, unit: '', label: 'Lens opacity' },
} as const;
type Field = keyof typeof FIELDS;

export function mountTune(hooks: Hooks) {
  const panel = document.createElement('details');
  panel.id = 'tune';
  panel.open = true;
  const summary = document.createElement('summary');
  summary.textContent = 'Tune';
  const out = document.createElement('pre');
  const copy = document.createElement('button');
  copy.textContent = 'Copy JSON';
  copy.onclick = () => navigator.clipboard?.writeText(out.textContent ?? '');
  const inputs = {} as Record<Field, HTMLInputElement>;
  const rows = {} as Record<Field, HTMLLabelElement>;
  panel.append(summary);
  for (const [name, f] of Object.entries(FIELDS) as [Field, (typeof FIELDS)[Field]][]) {
    const row = document.createElement('label');
    const input = document.createElement('input');
    [input.type, input.min, input.max, input.step] = ['range', String(f.min), String(f.max), String(f.step)];
    const value = document.createElement('output');
    input.oninput = () => {
      value.textContent = `${input.value}${f.unit}`;
      apply();
    };
    row.append(`${f.label} `, input, value);
    panel.append(row);
    [inputs[name], rows[name]] = [input, row];
  }
  panel.append(out, copy);
  document.body.append(panel);

  let frame: Frame | undefined;
  let contact: Contact | undefined;
  const num = (k: Field) => Number(inputs[k].value);
  function apply() {
    if (frame) {
      frame.fit = { offsetCm: [num('x') / 10, num('y') / 10, num('z') / 10], tiltDeg: num('tilt') };
      hooks.setFit(frame.fit);
      out.textContent = JSON.stringify({ sku: frame.sku, fit: frame.fit });
    }
    if (contact) {
      contact.opacity = num('opacity');
      hooks.setContactOpacity(contact.opacity);
      out.textContent = JSON.stringify({ sku: contact.sku, opacity: contact.opacity });
    }
    hooks.refresh();
  }
  const set = (k: Field, v: number) => {
    inputs[k].value = String(v);
    inputs[k].nextElementSibling!.textContent = `${v}${FIELDS[k].unit}`;
  };

  return {
    /** Point the panel at the product being tried on. */
    show(f: Frame | undefined, c: Contact | undefined) {
      [frame, contact] = [f, c];
      for (const k of ['x', 'y', 'z', 'tilt'] as Field[]) rows[k].hidden = !f;
      rows.opacity.hidden = !c;
      if (f) {
        f.fit.offsetCm.forEach((v, i) => set((['x', 'y', 'z'] as Field[])[i], Math.round(v * 100) / 10));
        set('tilt', f.fit.tiltDeg);
      }
      if (c) set('opacity', c.opacity);
      out.textContent = f ? JSON.stringify({ sku: f.sku, fit: f.fit }) : c ? JSON.stringify({ sku: c.sku, opacity: c.opacity }) : '';
    },
  };
}
