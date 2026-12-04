import test from 'node:test'
import assert from 'node:assert/strict'

import { parseAzgaarExport } from '../src/lib/mapLab.ts'
import {
  detectMapMacroFocus,
  formatBurgBatchForModel,
  formatMapMacroForModel,
  summarizeBurgBatch,
  summarizeMapMacro,
} from '../src/lib/mapMacro.ts'
import {
  buildStateRankings,
  formatStateRankingsForModel,
  wantsStateRankings,
} from '../src/lib/mapRankings.ts'

const fixture = JSON.stringify({
  info: { mapName: 'Macrovia', mapId: 77, seed: 'macro-seed' },
  settings: {
    heightExponent: 1.8,
    distanceScale: 10,
    distanceUnit: 'km',
    areaUnit: 'square',
    populationRate: 100,
    urbanization: 2,
  },
  pack: {
    cells: [
      { i: 0, p: [10, 10], c: [1], g: 0, h: 25, area: 2, f: 1, t: 1, r: 1, biome: 4, pop: 5, culture: 1, burg: 1, state: 1, religion: 1, province: 1, good: 1, market: 1, development: 60, prosperity: 70 },
      { i: 1, p: [30, 10], c: [0, 2], g: 1, h: 35, area: 2, f: 1, t: 2, r: 1, biome: 6, pop: 3, culture: 1, burg: 2, state: 1, religion: 1, province: 1, good: 2, market: 1, development: 70, prosperity: 75 },
      { i: 2, p: [70, 70], c: [1, 3], g: 2, h: 45, area: 2, f: 1, t: 2, r: 2, biome: 1, pop: 2, culture: 2, burg: 3, state: 2, religion: 2, province: 2, good: 2, market: 2, development: 35, prosperity: 30 },
      { i: 3, p: [90, 80], c: [2], g: 3, h: 30, area: 2, f: 1, t: 1, r: 0, biome: 3, pop: 1, culture: 2, burg: 0, state: 2, religion: 2, province: 2, good: 1, market: 2, development: 30, prosperity: 25 },
    ],
    features: [
      0,
      { i: 1, name: 'Macro Continent', type: 'island', subtype: 'continent', land: true, area: 8 },
    ],
    biomes: [
      { i: 0, name: 'Marine', habitability: 0 },
      { i: 1, name: 'Hot desert', habitability: 4 },
      { i: 3, name: 'Savanna', habitability: 22 },
      { i: 4, name: 'Grassland', habitability: 30 },
      { i: 6, name: 'Temperate forest', habitability: 100 },
    ],
    cultures: [
      { i: 0, name: 'Wildlands' },
      { i: 1, name: 'Northfolk' },
      { i: 2, name: 'Southfolk' },
    ],
    religions: [
      { i: 0, name: 'None' },
      { i: 1, name: 'Solar Rite' },
      { i: 2, name: 'River Faith' },
    ],
    states: [
      { i: 0, name: 'Neutrals' },
      {
        i: 1,
        name: 'Northrealm',
        fullName: 'Kingdom of Northrealm',
        form: 'Monarchy',
        formName: 'Kingdom',
        neighbors: [2],
        diplomacy: ['', '', 'Enemy'],
        military: [{ i: 0, t: 1200 }],
        economy: {
          treasury: 5000,
          collected: 800,
          pocketed: 80,
          salesTax: 0.08,
          pollTax: 0.07,
          marketFee: 30,
          budget: { corruption: 10 },
        },
      },
      {
        i: 2,
        name: 'Southrealm',
        fullName: 'Republic of Southrealm',
        form: 'Republic',
        formName: 'Republic',
        neighbors: [1],
        diplomacy: ['', 'Enemy', ''],
        military: [{ i: 0, t: 700 }],
        economy: {
          treasury: 2200,
          collected: 420,
          pocketed: 20,
          salesTax: 0.05,
          pollTax: 0.05,
          marketFee: 15,
          budget: { corruption: 5 },
        },
      },
    ],
    provinces: [
      { i: 0, name: 'None' },
      { i: 1, name: 'North Province', state: 1 },
      { i: 2, name: 'South Province', state: 2 },
    ],
    burgs: [
      0,
      { i: 1, name: 'Rainport', x: 10, y: 10, cell: 0, state: 1, feature: 1, culture: 1, population: 10, capital: 1, port: 1, product: 100, production: [[1, 10]] },
      { i: 2, name: 'Pinewatch', x: 30, y: 10, cell: 1, state: 1, feature: 1, culture: 1, population: 5, port: 0, product: 50, production: [[2, 4]] },
      { i: 3, name: 'Drywell', x: 70, y: 70, cell: 2, state: 2, feature: 1, culture: 2, population: 8, capital: 1, port: 0, product: 70, production: [[2, 6]] },
    ],
    goods: [
      { i: 0, name: 'None', value: 0 },
      { i: 1, name: 'Grain', value: 2 },
      { i: 2, name: 'Iron', value: 5 },
    ],
    markets: [
      { i: 1, centerBurgId: 1, goods: {} },
      { i: 2, centerBurgId: 3, goods: {} },
    ],
    deals: [
      [1, 2, 1, 0, 10, 4, 0, 0, 1],
      [1, 2, 2, 2, 5, 8, 0, 0, 1],
      [3, 1, 2, 0, 3, 7, 0, 0, 1],
    ],
    rivers: [
      { i: 1, name: 'North River', type: 'River', length: 20, discharge: 300, cells: [0, 1] },
      { i: 2, name: 'South Creek', type: 'Creek', length: 10, discharge: 80, cells: [2] },
    ],
    routes: [
      { i: 1, name: 'Royal Road', group: 'roads', length: 25, points: [[10, 10, 0], [30, 10, 1]] },
      { i: 2, name: 'Border Road', group: 'roads', length: 60, points: [[30, 10, 1], [70, 70, 2]] },
    ],
    markers: [
      { i: 1, name: 'Old Tower', cell: 1, tags: ['ruin'] },
      { i: 2, name: 'Sun Shrine', cell: 0, tags: ['holy'] },
    ],
    zones: [
      { i: 1, name: 'Old March', cells: [0, 1], tags: ['frontier'] },
    ],
    journeys: [
      { i: 1, name: 'Pilgrim Way', segments: [{ i: 0, points: [[10, 10, 0], [30, 10, 1]] }], tags: ['pilgrimage'] },
    ],
    events: [
      { i: 1, type: 'war', name: 'Border War', start: '120', attackers: [1], defenders: [2], tags: ['war'] },
      { i: 2, type: 'alliance', name: 'Old Pact', start: '90', end: '95', states: [1, 2], tags: ['diplomacy'] },
    ],
  },
  grid: {
    cells: [
      { i: 0, h: 25, temp: 8, prec: 20 },
      { i: 1, h: 35, temp: 10, prec: 12 },
      { i: 2, h: 45, temp: 24, prec: 2 },
      { i: 3, h: 30, temp: 20, prec: 4 },
    ],
  },
})

test('macro summary computes state climate and population locally', () => {
  const snapshot = parseAzgaarExport(fixture)
  const summary = summarizeMapMacro(snapshot, { kind: 'state', id: 1 })
  assert.ok(summary)
  assert.equal(summary.distanceUnit, 'km')
  assert.equal(summary.areaUnit, 'km²')
  assert.equal(summary.cellCount, 2)
  assert.equal(summary.population?.rural, 800)
  assert.equal(summary.population?.urban, 3000)
  assert.equal(summary.population?.total, 3800)
  assert.equal(summary.population?.urbanShare, 0.7895)
  assert.equal(summary.climate?.precipitationMm?.median, 1200)
  assert.equal(summary.climate?.precipitationMm?.max, 2000)
  assert.equal(summary.politics?.neighbors?.[0]?.name, 'Southrealm')
  assert.equal(summary.politics?.neighbors?.[0]?.relation, 'Enemy')
  assert.equal(summary.politics?.finance?.treasury, 5000)
})

test('macro summary derives ecology, transport and story structure without raw arrays', () => {
  const snapshot = parseAzgaarExport(fixture)
  const summary = summarizeMapMacro(snapshot, { kind: 'feature', id: 1 })
  assert.ok(summary)
  assert.equal(summary.transport?.routes, 2)
  assert.equal(summary.transport?.rivers, 2)
  assert.equal(summary.transport?.majorRivers[0]?.name, 'North River River')
  assert.equal(summary.story?.markers, 2)
  assert.equal(summary.story?.zones, 1)
  assert.equal(summary.story?.journeys, 1)
  assert.equal(summary.story?.events, 2)
  assert.equal(summary.politics?.activeWars[0], 'Border War')
  assert.ok(summary.terrain?.biomes.some((row) => row.name === 'Grassland'))
})

test('cross-border deals become imports, exports and partners for one state', () => {
  const snapshot = parseAzgaarExport(fixture)
  const summary = summarizeMapMacro(snapshot, { kind: 'state', id: 1 })
  assert.ok(summary)
  // Northrealm: 10*4 sale to South = export 40; 5*8 demand from South = import 40;
  // South burg selling 3*7 into North market = import 21.
  assert.equal(summary.economy?.exportsValue, 40)
  assert.equal(summary.economy?.importsValue, 61)
  assert.equal(summary.economy?.tradeBalance, -21)
  assert.equal(summary.economy?.tradePartners[0]?.name, 'Southrealm')
})

test('country climate question opens climate only, not broad overview or politics', () => {
  const focus = detectMapMacroFocus('这个国家哪里降水多哪里少？')
  assert.equal(focus.has('climate'), true)
  assert.equal(focus.has('overview'), false)
  assert.equal(focus.has('politics'), false)
})

test('explicit macro overview asks for all sections', () => {
  const focus = detectMapMacroFocus('给我看这个国家的总体概况')
  assert.equal(focus.has('overview'), true)
})

test('multi-city batch compares several cities in one local pass', () => {
  const snapshot = parseAzgaarExport(fixture)
  const cities = snapshot.entities.filter((entity) => entity.type === 'burg')
  const batch = summarizeBurgBatch(snapshot, cities)
  assert.equal(batch.rows.length, 3)
  const text = formatBurgBatchForModel(batch, new Set(['overview']))
  assert.match(text, /Rainport/)
  assert.match(text, /Pinewatch/)
  assert.match(text, /Drywell/)
  assert.match(text, /最湿/)
  assert.match(text, /直线距离/)
})

test('formatted macro does not expose raw cell arrays', () => {
  const snapshot = parseAzgaarExport(fixture)
  const summary = summarizeMapMacro(snapshot, { kind: 'world' })
  assert.ok(summary)
  const text = formatMapMacroForModel(summary, new Set(['climate', 'population']))
  assert.match(text, /宏观地图摘要/)
  assert.match(text, /降水/)
  assert.match(text, /人口/)
  assert.doesNotMatch(text, /"cells"/)
  assert.doesNotMatch(text, /prec":/)
  assert.doesNotMatch(text, /grid/)
})


test('state macro derives territorial continuity, boundary mismatch and navigable rivers locally', () => {
  const snapshot = parseAzgaarExport(fixture)
  const summary = summarizeMapMacro(snapshot, { kind: 'state', id: 1 })
  assert.ok(summary)
  assert.equal(summary.politics?.territorialContinuity?.components, 1)
  assert.equal(summary.politics?.territorialContinuity?.largestAreaShare, 1)
  assert.equal(summary.politics?.boundaryStructure?.adjacencyEdges, 1)
  assert.equal(summary.politics?.boundaryStructure?.cultureMismatchShare, 1)
  assert.equal(summary.politics?.boundaryStructure?.religionMismatchShare, 1)
  assert.equal(summary.transport?.navigableRivers, 1)
  assert.ok((summary.transport?.routeDensity ?? 0) > 0)
  assert.ok((summary.transport?.riverDensity ?? 0) > 0)
})

test('settlement climate bias is precomputed rather than left to model arithmetic', () => {
  const snapshot = parseAzgaarExport(fixture)
  const summary = summarizeMapMacro(snapshot, { kind: 'state', id: 1 })
  assert.ok(summary)
  assert.notEqual(summary.society?.settlementClimateBias?.precipitationMm, undefined)
  assert.notEqual(summary.society?.settlementClimateBias?.temperatureC, undefined)
})


test('continent comparison ranks states locally without dumping state arrays', () => {
  const snapshot = parseAzgaarExport(fixture)
  const rankingIntent = '这个大陆哪个国家最湿，人口最多？'
  assert.equal(wantsStateRankings(rankingIntent), true)
  const focus = detectMapMacroFocus(rankingIntent)
  const rows = buildStateRankings(snapshot, { kind: 'feature', id: 1 })
  assert.equal(rows.length, 2)
  const text = formatStateRankingsForModel(rows, focus)
  assert.match(text, /较湿/)
  assert.match(text, /人口较多/)
  assert.match(text, /Northrealm/)
  assert.match(text, /Southrealm/)
  assert.doesNotMatch(text, /"cells"/)
})
