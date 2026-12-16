import { test } from 'node:test';
import assert from 'node:assert/strict';
import { matchTitle, type MatchResult } from '../src/core/match/index.ts';
import { catalogue } from './helpers.ts';

function matchedId(m: MatchResult): string | undefined {
  return m.status === 'matched' ? m.benchmark.id : undefined;
}

test('matches each benchmark GPU from realistic titles', () => {
  const cases: [string, string][] = [
    ['MSI GeForce RTX 3060 VENTUS 2X 12G OC Graphics Card', 'rtx-3060-12gb'],
    ['NVIDIA RTX 3070 Founders Edition 8GB GDDR6', 'rtx-3070-8gb'],
    ['ASUS TUF Gaming RTX3080 10GB OC LHR', 'rtx-3080-10gb'],
    ['Gigabyte RTX 3080 Ti Gaming OC 12GB GDDR6X', 'rtx-3080-ti-12gb'],
    ['EVGA GeForce RTX 3090 FTW3 Ultra 24GB', 'rtx-3090-24gb'],
    ['Inno3D RTX 3080 iChill X4 10GB LHR', 'rtx-3080-10gb'],
    ['PNY RTX 3090 24GB XLR8 boxed, tested working, no faults', 'rtx-3090-24gb'],
    ['ASUS ROG Strix RTX 3080 10GB V2 OC PCIe 4.0 x16', 'rtx-3080-10gb'],
  ];
  for (const [title, id] of cases) assert.equal(matchedId(matchTitle(title, catalogue)), id, title);
});

test('3080 is never confused with 3080 Ti, and 10GB never with 12GB', () => {
  assert.equal(matchedId(matchTitle('RTX 3080 10GB', catalogue)), 'rtx-3080-10gb');
  assert.equal(matchedId(matchTitle('RTX 3080 Ti 12GB', catalogue)), 'rtx-3080-ti-12gb');
  // A 3080 12GB is a different card with no benchmark.
  assert.equal(matchTitle('RTX 3080 12GB LHR', catalogue).status, 'not_tracked');
  // A 3080 Ti with 10GB doesn't exist.
  assert.equal(matchTitle('RTX 3080 Ti 10GB', catalogue).status, 'check_manually');
  // "Ti" away from the model number is a doubt, not a guess.
  assert.equal(matchTitle('RTX 3080 10GB not Ti', catalogue).status, 'check_manually');
  // RTX 3060 Ti 8GB is not RTX 3060 12GB.
  assert.notEqual(matchedId(matchTitle('RTX 3060 Ti 8GB', catalogue)), 'rtx-3060-12gb');
  // RTX 3060 8GB is not RTX 3060 12GB.
  assert.equal(matchTitle('RTX 3060 8GB', catalogue).status, 'not_tracked');
});

test('missing VRAM is inferred only when the card came in one size', () => {
  const m = matchTitle('NVIDIA RTX 3090 Founders Edition', catalogue);
  assert.equal(matchedId(m), 'rtx-3090-24gb');
  assert.ok(m.status === 'matched' && m.notes.some((n) => n.includes('only comes in 24GB')));
  assert.equal(matchTitle('RTX 3080 Founders Edition', catalogue).status, 'check_manually');
  assert.equal(matchTitle('Zotac RTX 3060 Twin Edge', catalogue).status, 'check_manually');
});

test('laptop GPUs are excluded', () => {
  for (const title of ['RTX 3080 Laptop GPU 16GB', 'RTX 3070 Max-Q 8GB', 'RTX 3080 mobile MXM module', 'Gaming notebook RTX 3060']) {
    assert.equal(matchTitle(title, catalogue).status, 'excluded', title);
  }
});

test('faulty, spares, untested, box only, parts and full PCs are excluded', () => {
  const titles = [
    'RTX 3080 10GB FAULTY',
    'RTX 3090 spares or repair',
    'RTX 3070 untested',
    'RTX 3080 10GB not tested sold as seen',
    'RTX 3080 box only',
    'RTX 3090 Empty Box',
    'RTX 3080 cooler heatsink',
    'RTX 3090 FE backplate',
    'EK water block for RTX 3080',
    'RTX 3080 waterblock',
    'Gaming PC RTX 3080 Ryzen 7 32GB RAM',
    'Full PC build with RTX 3070',
    'WANTED RTX 3080',
    'RTX 3080 artifacting',
    // Titles from the first live scan, 16 Dec 2026, that were wrongly scored as deals.
    'Palit GeForce RTX 3080 GamingPro 10GB Intermittent Fault',
    'RTX 3080 10GB Fans Spin No Image',
    'Gigabyte RTX 3080 10GB No Display',
    'RTX 3090 24GB black screen after 10 minutes',
    'RTX 3070 8GB code 43',
    'Aio Water cooled Rtx3080 SURGE DAMAGED',
  ];
  for (const title of titles) assert.equal(matchTitle(title, catalogue).status, 'excluded', title);
});

test('negated words do not exclude a working card', () => {
  assert.equal(matchedId(matchTitle('RTX 3080 10GB no artifacts, not faulty', catalogue)), 'rtx-3080-10gb');
  assert.equal(matchedId(matchTitle('RTX 3080 10GB fault free, no display issues', catalogue)), 'rtx-3080-10gb');
  assert.equal(matchedId(matchTitle('RTX 3090 24GB no faults, no crashes, no damage', catalogue)), 'rtx-3090-24gb');
});

test('"read description" titles go to check manually, never scored', () => {
  for (const title of ['EVGA GeForce RTX 3090 FTW3 24GB GDDR6X ( READ DISCRIPTION )', 'RTX 3080 10GB please read', 'RTX 3070 8GB sold as seen']) {
    const m = matchTitle(title, catalogue);
    assert.notEqual(m.status, 'matched', title);
  }
  const m = matchTitle('RTX 3080 10GB please read', catalogue);
  assert.equal(m.status, 'check_manually');
  assert.match(m.status === 'check_manually' ? m.reasons[0]! : '', /please read/);
});

test('unclear GPU listings go to check manually', () => {
  const titles = [
    'RTX 3080 10GB or 3090 24GB',
    'RTX 3070 8GB with Ryzen 5 5600X',
    'Job lot RTX 3070 8GB',
    '2x RTX 3060 12GB',
    'RTX 3090 24GB x 2',
    'RTX 3080 10GB 12GB',
  ];
  for (const title of titles) assert.equal(matchTitle(title, catalogue).status, 'check_manually', title);
});

test('AMD cards and unrelated items are not tracked', () => {
  assert.equal(matchTitle('Sapphire Radeon RX 6800 XT 16GB', catalogue).status, 'not_tracked');
  assert.equal(matchTitle('Logitech G Pro mouse', catalogue).status, 'not_tracked');
});

test('RAM: DDR5 2x16GB kit matches, in many spellings', () => {
  const titles = [
    'Corsair Vengeance 32GB (2x16GB) DDR5 6000MHz CL36',
    'G.Skill Trident Z5 RGB DDR5 32GB 2 x 16GB 6400 MT/s',
    'Kingston Fury Beast 16GB x2 DDR5-5600 Desktop Computer Memory',
  ];
  for (const title of titles) assert.equal(matchedId(matchTitle(title, catalogue)), 'ddr5-32gb-2x16', title);
});

test('RAM: DDR4 is never DDR5, a single stick is never a kit, SO-DIMM is never desktop', () => {
  assert.equal(matchTitle('Corsair Vengeance LPX 32GB (2x16GB) DDR4 3200MHz', catalogue).status, 'not_tracked');
  assert.equal(matchTitle('Crucial 32GB (1x32GB) DDR5 5600MHz single stick', catalogue).status, 'not_tracked');
  assert.equal(matchTitle('Crucial 32GB DDR5 5600 single stick', catalogue).status, 'not_tracked');
  assert.equal(matchTitle('Crucial 32GB (2x16GB) DDR5 SODIMM laptop memory', catalogue).status, 'not_tracked');
  assert.equal(matchTitle('Samsung 32GB (2x16GB) DDR5 ECC registered server RDIMM', catalogue).status, 'not_tracked');
  assert.equal(matchTitle('64GB (4x16GB) DDR5 6000MHz', catalogue).status, 'not_tracked');
});

test('RAM: unclear listings go to check manually', () => {
  const titles = [
    'Corsair 32GB DDR5 6000MHz', // one stick or two?
    'Corsair Vengeance 32GB 2x16GB RAM', // no generation
    'DDR4 / DDR5 32GB 2x16GB', // two generations
    'DDR5 2x16GB 2x8GB', // two layouts
  ];
  for (const title of titles) assert.equal(matchTitle(title, catalogue).status, 'check_manually', title);
});

test('RAM: faulty and untested sticks are excluded', () => {
  assert.equal(matchTitle('DDR5 32GB (2x16GB) faulty', catalogue).status, 'excluded');
  assert.equal(matchTitle('DDR5 32GB 2x16GB untested', catalogue).status, 'excluded');
});
