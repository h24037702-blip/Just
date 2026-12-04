import assert from 'node:assert/strict'
import test from 'node:test'

import {
  analyzeMapAtlasScope,
  compareMapAtlasBurgs,
  rankMapAtlasStates,
} from '../src/lib/mapAtlasMacro.ts'

const data = {
  settings: {
    heightExponent: 1.8,
    distanceScale: 10,
    distanceUnit: 'km',
    areaUnit: 'square',
    populationRate: 100,
    urbanization: 2,
    options: {
      map: {
        geography: {
          coordinates: { latN: 55, latS: 35, latT: 20, lonW: -10, lonE: 30, lonT: 40 },
        },
        climate: {
          temperature: { equator: 28, northPole: -20, southPole: -25 },
          precipitation: 100,
          winds: [225, 45, 225, 315, 135, 315],
        },
        lore: { calendar: { year: 1200, era: 'Age of Ash', eraShort: 'AA' } },
        eras: [
          { level: 25, name: 'Ancient' },
          { level: 50, name: 'Medieval' },
        ],
        transports: [
          { name: 'Foot', domain: 'land', speed: 5, hoursPerDay: 8 },
          { name: 'Horseback', domain: 'land', speed: 10, hoursPerDay: 8 },
        ],
        military: {
          units: [
            { name: 'Infantry', type: 'melee', crew: 1, attack: 1, defense: 1, speed: 1, range: 1, morale: 1 },
          ],
        },
      },
    },
  },
  mapCoordinates: { latN: 55, latS: 35, latT: 20, lonW: -10, lonE: 30, lonT: 40 },
  pack: {
    cells: [
      { i: 0, p: [10, 10], c: [1], g: 0, h: 25, area: 2, f: 1, t: 1, r: 1, biome: 4, pop: 5, culture: 1, burg: 1, state: 1, religion: 1, province: 1, good: 1, market: 1, development: 60, prosperity: 70 },
      { i: 1, p: [30, 10], c: [0, 2], g: 1, h: 35, area: 2, f: 1, t: 2, r: 1, biome: 6, pop: 3, culture: 1, burg: 2, state: 1, religion: 1, province: 1, good: 2, market: 1, development: 70, prosperity: 75 },
      { i: 2, p: [70, 70], c: [1, 3], g: 2, h: 45, area: 2, f: 1, t: 2, r: 2, biome: 1, pop: 2, culture: 2, burg: 3, state: 2, religion: 2, province: 2, good: 2, market: 2, development: 35, prosperity: 30 },
      { i: 3, p: [90, 80], c: [2], g: 3, h: 30, area: 2, f: 1, t: 1, r: 0, biome: 3, pop: 1, culture: 2, burg: 0, state: 2, religion: 2, province: 2, good: 1, market: 2, development: 30, prosperity: 25 },
    ],
    features: [
      { i: 1, name: 'Macro Continent', type: 'island', subtype: 'continent', land: true, area: 8 },
    ],
    biomes: [
      { i: 1, name: 'Hot desert', habitability: 4 },
      { i: 3, name: 'Savanna', habitability: 22 },
      { i: 4, name: 'Grassland', habitability: 30 },
      { i: 6, name: 'Temperate forest', habitability: 100 },
    ],
    cultures: [
      { i: 1, name: 'Northfolk', type: 'Generic', origins: [null] },
      { i: 2, name: 'Southfolk', type: 'River', origins: [1] },
    ],
    religions: [
      { i: 1, name: 'Solar Rite', type: 'Organized', origins: [null] },
      { i: 2, name: 'River Faith', type: 'Folk', origins: [1] },
    ],
    states: [
      {
        i: 1,
        name: 'Northrealm',
        fullName: 'Kingdom of Northrealm',
        form: 'Monarchy',
        formName: 'Kingdom',
        neighbors: [2],
        diplomacy: ['', '', 'Enemy'],
        military: [{ i: 0, t: 1200, a: 12 }],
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
        military: [{ i: 0, t: 700, a: 7 }],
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
      { i: 1, name: 'North Province', state: 1 },
      { i: 2, name: 'South Province', state: 2 },
    ],
    burgs: [
      { i: 1, name: 'Rainport', x: 10, y: 10, cell: 0, state: 1, feature: 1, culture: 1, population: 10, capital: 1, port: 1, product: 100, production: [[1, 10]] },
      { i: 2, name: 'Pinewatch', x: 30, y: 10, cell: 1, state: 1, feature: 1, culture: 1, population: 5, port: 0, product: 50, production: [[2, 4]] },
      { i: 3, name: 'Drywell', x: 70, y: 70, cell: 2, state: 2, feature: 1, culture: 2, population: 8, capital: 1, port: 0, product: 70, production: [[2, 6]] },
    ],
    goods: [
      { i: 1, name: 'Grain', value: 2 },
      { i: 2, name: 'Iron', value: 5 },
    ],
    markets: [
      {
        i: 1,
        name: 'North Market',
        centerBurgId: 1,
        goods: {
          1: { stock: 0.005, price: 6 },
          2: { stock: 2, price: 4 },
        },
        rural: { earned: 100, spent: 70, margin: 12 },
      },
      {
        i: 2,
        name: 'South Market',
        centerBurgId: 3,
        goods: {
          1: { stock: 2, price: 1.5 },
          2: { stock: 1, price: 8 },
        },
        rural: { earned: 60, spent: 80, margin: 8 },
      },
    ],
    deals: [
      [1, 2, 1, 0, 10, 4, 2, 1, 0.5],
      [1, 2, 2, 2, 5, 8, 1, 2, 0.4],
      [3, 1, 2, 0, 3, 7, 1, 1, 0.2],
    ],
    rivers: [
      { i: 1, name: 'North River', type: 'River', length: 20, discharge: 300, basin: 1, cells: [0, 1] },
      { i: 2, name: 'South Creek', type: 'Creek', length: 10, discharge: 80, basin: 2, cells: [2] },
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
      {
        i: 1,
        name: 'Pilgrim Way',
        type: 'Pilgrimage',
        segments: [
          {
            i: 0,
            name: 'North road',
            from: 0,
            to: 1,
            transport: 'Horseback',
            speed: 10,
            distance: 10,
            visible: true,
            points: [[10, 10, 0], [30, 10, 1]],
          },
          {
            i: 1,
            name: 'Unused detour',
            from: 1,
            to: 0,
            transport: 'Horseback',
            speed: 10,
            distance: 100,
            visible: false,
            points: [[30, 10, 1], [10, 10, 0]],
          },
        ],
        tags: ['pilgrimage'],
      },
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
}

const northCells = data.pack.cells.filter(cell => cell.state === 1)
const continentCells = data.pack.cells

test('climate macro converts Azgaar precipitation to millimetres locally', () => {
  const text = analyzeMapAtlasScope(data, 'Northrealm', northCells, 'climate')
  assert.match(text, /1200/)
  assert.match(text, /2000/)
  assert.match(text, /mm/)
  assert.doesNotMatch(text, /0-255/)
})

test('population macro uses Azgaar population and urbanization scales', () => {
  const text = analyzeMapAtlasScope(data, 'Northrealm', northCells, 'population')
  assert.match(text, /3800/)
  assert.match(text, /3000/)
  assert.match(text, /79%/)
  assert.match(text, /Rainport/)
})

test('society macro derives culture and religion hierarchy without raw arrays', () => {
  const text = analyzeMapAtlasScope(data, 'Macro Continent', continentCells, 'society')
  assert.match(text, /Northfolk/)
  assert.match(text, /Southfolk/)
  assert.match(text, /Solar Rite/)
  assert.match(text, /River Faith/)
  assert.match(text, /谱系/)
  assert.doesNotMatch(text, /"origins"/)
})

test('politics macro uses regiment total troops and state finance', () => {
  const text = analyzeMapAtlasScope(data, 'Northrealm', northCells, 'politics')
  assert.match(text, /1200/)
  assert.match(text, /5000/)
  assert.match(text, /Southrealm\(Enemy\)/)
  assert.match(text, /跨文化约 100%/)
})

test('economy macro finds comparable price pressure and base-value trade', () => {
  const text = analyzeMapAtlasScope(data, 'Northrealm', northCells, 'economy')
  assert.match(text, /North Market\/Grain×3/)
  assert.match(text, /近零库存/)
  assert.match(text, /进口 40/)
  assert.match(text, /出口 20/)
  assert.match(text, /差额 -20/)
})

test('transport macro derives route hubs and Azgaar navigable rivers locally', () => {
  const text = analyzeMapAtlasScope(data, 'Northrealm', northCells, 'transport')
  assert.match(text, /可航判据/)
  assert.match(text, /1 条/)
  assert.match(text, /Rainport/)
  assert.match(text, /Pinewatch/)
})

test('setting macro exposes world generation anchors only when requested', () => {
  const text = analyzeMapAtlasScope(data, 'Macro Continent', continentCells, 'setting')
  assert.match(text, /纬度 35°～55°/)
  assert.match(text, /Age of Ash/)
  assert.match(text, /盛行风/)
  assert.match(text, /Horseback/)
  assert.match(text, /Infantry/)
})

test('state ranking is computed inside the selected continent', () => {
  const text = rankMapAtlasStates(data, continentCells, 'climate')
  assert.match(text, /Northrealm/)
  assert.match(text, /Southrealm/)
  assert.match(text, /较湿/)
  assert.match(text, /较干/)
  assert.match(text, /原始 cell\/市场\/交易表没有进入模型上下文/)
})

test('multi-city comparison reads several cities in one call-shaped batch', () => {
  const inputs = data.pack.burgs.map(row => ({ id: String(row.i), name: row.name, row }))
  const text = compareMapAtlasBurgs(data, inputs, 'overview')
  assert.match(text, /Rainport/)
  assert.match(text, /Pinewatch/)
  assert.match(text, /Drywell/)
  assert.match(text, /最湿/)
  assert.match(text, /直线距离/)
  assert.match(text, /不冒充道路行程/)
})


test('story macro reproduces Azgaar journey calendar-time rules locally', () => {
  const text = analyzeMapAtlasScope(data, 'Northrealm', northCells, 'story')
  assert.match(text, /Pilgrimage/)
  assert.match(text, /Horseback×1/)
  assert.match(text, /中位路程 100 km/)
  assert.match(text, /中位日历耗时 1\.08 天/)
  assert.match(text, /隐藏备选段 1/)
  assert.match(text, /Pilgrim Way\(100 km \/ 1\.08 天/)
})
