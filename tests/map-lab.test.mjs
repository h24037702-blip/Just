import test from 'node:test'
import assert from 'node:assert/strict'

import {
  buildMultiEntityContext,
  findMapEntities,
  listContinents,
  parseAzgaarExport,
  summarizeMapScope,
} from '../src/lib/mapLab.ts'

const fixture = JSON.stringify({
  info: {
    mapName: 'Testland',
    mapId: 42,
    seed: 'seed',
  },
  settings: {
    heightExponent: 1.8,
  },
  pack: {
    cells: [
      { i: 0, p: [10, 10], g: 0, h: 25, area: 1, f: 1, state: 1, biome: 1 },
      { i: 1, p: [20, 10], g: 1, h: 30, area: 1, f: 1, state: 1, biome: 1 },
      { i: 2, p: [80, 80], g: 2, h: 40, area: 1, f: 1, state: 2, biome: 2 },
    ],
    features: [
      0,
      { i: 1, name: 'Mainland', land: true, subtype: 'continent', type: 'island' },
    ],
    biomes: [
      { i: 0, name: 'Marine' },
      { i: 1, name: 'Grassland' },
      { i: 2, name: 'Desert' },
    ],
    cultures: [
      { i: 0, name: 'Wildlands' },
      { i: 1, name: 'Northfolk' },
    ],
    states: [
      { i: 0, name: 'Neutrals' },
      { i: 1, name: 'Northrealm', fullName: 'Kingdom of Northrealm' },
      { i: 2, name: 'Southrealm', fullName: 'Republic of Southrealm' },
    ],
    provinces: [],
    religions: [],
    rivers: [],
    markers: [],
    routes: [],
    journeys: [],
    burgs: [
      0,
      { i: 1, name: 'Greyport', x: 10, y: 10, cell: 0, state: 1, feature: 1, culture: 1, population: 10 },
      { i: 2, name: 'Pinewatch', x: 20, y: 10, cell: 1, state: 1, feature: 1, culture: 1, population: 6 },
      { i: 3, name: 'Redwell', x: 80, y: 80, cell: 2, state: 2, feature: 1, culture: 1, population: 4 },
    ],
  },
  grid: {
    cells: [
      { i: 0, h: 25, temp: 8, prec: 20 },
      { i: 1, h: 30, temp: 10, prec: 10 },
      { i: 2, h: 40, temp: 22, prec: 2 },
    ],
  },
})

test('Azgaar Full JSON parses entities and continent scope', () => {
  const snapshot = parseAzgaarExport(fixture)
  assert.equal(snapshot.exportMode, 'full')
  assert.equal(snapshot.name, 'Testland')
  assert.equal(listContinents(snapshot).length, 1)
  assert.equal(listContinents(snapshot)[0].name, 'Mainland')
})

test('state summary excludes climate cells from other states', () => {
  const snapshot = parseAzgaarExport(fixture)
  const summary = summarizeMapScope(snapshot, { kind: 'state', id: 1 })
  assert.equal(summary.available, true)
  assert.equal(summary.cellCount, 2)
  assert.equal(summary.precipitation?.meanMm, 1500)
  assert.equal(summary.precipitation?.minMm, 1000)
  assert.equal(summary.precipitation?.maxMm, 2000)
  assert.equal(summary.temperature?.meanC, 9)
})

test('continent summary includes all land cells on that feature', () => {
  const snapshot = parseAzgaarExport(fixture)
  const summary = summarizeMapScope(snapshot, { kind: 'feature', id: 1 })
  assert.equal(summary.cellCount, 3)
  assert.equal(summary.precipitation?.minMm, 200)
  assert.equal(summary.precipitation?.maxMm, 2000)
})

test('batch entity context collapses shared state instead of repeating it', () => {
  const snapshot = parseAzgaarExport(fixture)
  const entities = findMapEntities(snapshot, ['Greyport', 'Pinewatch'], 8)
  const context = buildMultiEntityContext(snapshot, entities)
  assert.equal(entities.length, 2)
  assert.deepEqual(context.common, ['同属国家：Northrealm', '同一陆地/水体：Mainland', '共同文化：Northfolk'])
  assert.match(context.compactText, /共同背景/)
  assert.equal((context.compactText.match(/Northrealm/g) ?? []).length, 1)
})

test('batch lookup can return places from multiple states in one call', () => {
  const snapshot = parseAzgaarExport(fixture)
  const entities = findMapEntities(snapshot, ['Greyport', 'Redwell'], 8)
  assert.deepEqual(entities.map((entity) => entity.name), ['Greyport', 'Redwell'])
  const context = buildMultiEntityContext(snapshot, entities)
  assert.equal(context.common.some((line) => line.includes('国家')), false)
  assert.match(context.compactText, /Northrealm/)
  assert.match(context.compactText, /Southrealm/)
})
