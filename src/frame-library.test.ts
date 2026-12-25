import { expect, test } from 'vitest';
import primzee from '../data/clients/primzee.json';
import { onModel, onNewest, unnamed } from '../tools/frame-library.mjs';

// PRIMZEE's Admin picks each frame colour's model from its library; the build maps it (tools/build-clients.mjs).
test('a published frame follows its library model: rebuilt versions, withdrawn models, unknown ones', () => {
  const library = [
    { sku: 'G04', name: 'Library name', glb: '/frames/p/g04/v2.glb', poster: '/frames/p/g04/v2.png', lenses: ['clear'] },
    { sku: 'G39', name: 'Blobs', glb: '/frames/p/g39/v1.glb', withdrawn: true },
  ];
  const shop = { sku: 'SHOP-1', name: 'Black Rectangular', names: { ar: { name: 'نظارة مستطيلة سوداء' } } }; // its other names stay its own
  // Picked at v1, rebuilt since: the colour shows v2 with the library's poster and lenses, under the shop's sku and names.
  expect(onModel(library, shop, '/frames/p/g04/v1.glb')).toEqual({ ...library[0], ...shop });
  expect(onModel(library, shop, '/frames/p/g39/v1.glb')).toBeUndefined(); // withdrawn: off the try-on
  expect(onModel(library, shop, '/frames/q/other/v1.glb')).toEqual({ glb: '/frames/q/other/v1.glb', ...shop }); // refused by the build
});

test('a published lens shade is worn in its texture\'s newest version; another client\'s texture stays, for the build to refuse', () => {
  const newest = ['/contacts/p/pearl-gray/v3.webp', '/contacts/p/pearl/v1.webp'];
  const shade = { sku: 'S1', name: 'Pearl Gray', opacity: 0.9 };
  expect(onNewest(newest, { ...shade, texture: '/contacts/p/pearl-gray/v2.webp' })).toEqual({ ...shade, texture: '/contacts/p/pearl-gray/v3.webp' });
  expect(onNewest(newest, { ...shade, texture: '/contacts/q/pearl-gray/v2.webp' }).texture).toBe('/contacts/q/pearl-gray/v2.webp');
});

test('the build names the products an Arabic page would show in English', () => {
  const sent = { ar: { name: 'نظارة' } }, listed = { 'G-1': { name: 'نظارة' } };
  expect(unnamed([{ sku: 'G-1' }, { sku: 'g-1' }, { sku: 'NEW' }, { sku: 'SENT', names: sent }, { sku: 'BLANK', names: { ar: { name: '' } } }], listed, 'ar')).toEqual(['NEW', 'BLANK']);
});

// PRIMZEE sells its clear frames with clear lenses only (review, Dec 2026: six could be tried with grey, brown and mirror
// ones, and the shopper who added them got clear). A model imported again takes the importer's choice: one lens each.
test('no frame of PRIMZEE offers a lens colour the shop does not sell', () => {
  expect(primzee.frameModels.filter((m) => m.lenses.length !== 1).map((m) => m.sku)).toEqual([]);
});
