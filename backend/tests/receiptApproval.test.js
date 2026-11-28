const { test } = require('node:test')
const assert = require('node:assert/strict')
const {
  isObjectId,
  parseApproval,
  purchaseTime,
  positionInHistory,
  hasReceipt,
  recordPurchase,
} = require('../utils/receiptApproval')

const NOW = new Date('2026-11-28T10:00:00Z')
const ID_A = 'aaaaaaaaaaaaaaaaaaaaaaaa'
const ID_B = 'bbbbbbbbbbbbbbbbbbbbbbbb'
const parse = (body, options = {}) => parseApproval(body, { now: NOW, ...options })

// --- isObjectId ------------------------------------------------------------

test('only a 24 character hex string is an id', () => {
  assert.equal(isObjectId(ID_A), true)
  assert.equal(isObjectId('AAAAAAAAAAAAAAAAAAAAAAAA'), true)
  for (const value of ['', 'abc', 'g'.repeat(24), `${ID_A}0`, null, undefined, 12, {}, [ID_A]]) {
    assert.equal(isObjectId(value), false, String(value))
  }
})

// --- parseApproval ---------------------------------------------------------

test('a good answer becomes one purchase per line with the unit price worked out', () => {
  const result = parse({ items: [{ itemId: ID_A, quantity: 3, price: 7.5 }] })
  assert.deepEqual(result, {
    ok: true,
    date: '2026-11-28',
    purchases: [{ itemId: ID_A, quantity: 3, price: 7.5, unitPrice: 2.5 }],
  })
})

test('lines for the same item are added together, whatever the case of the id', () => {
  const result = parse({
    items: [
      { itemId: ID_A, quantity: 1, price: 2.5 },
      { itemId: ID_B, quantity: 1, price: 1 },
      { itemId: ID_A.toUpperCase(), quantity: 2, price: 5.25 },
    ],
  })
  assert.deepEqual(result.purchases, [
    { itemId: ID_A, quantity: 3, price: 7.75, unitPrice: 2.58 },
    { itemId: ID_B, quantity: 1, price: 1, unitPrice: 1 },
  ])
})

test('sums are rounded so that float noise does not get saved', () => {
  const result = parse({
    items: [
      { itemId: ID_A, quantity: 0.1, price: 0.1 },
      { itemId: ID_A, quantity: 0.2, price: 0.2 },
    ],
  })
  assert.equal(result.purchases[0].quantity, 0.3)
  assert.equal(result.purchases[0].price, 0.3)
  assert.equal(result.purchases[0].unitPrice, 1)
})

test('the date comes from the answer, then the receipt, then today', () => {
  const items = [{ itemId: ID_A, quantity: 1, price: 1 }]
  assert.equal(parse({ date: '2026-11-01', items }, { receiptDate: '2026-11-23' }).date, '2026-11-01')
  assert.equal(parse({ items }, { receiptDate: '2026-11-23' }).date, '2026-11-23')
  assert.equal(parse({ date: '', items }, { receiptDate: '2026-11-23' }).date, '2026-11-23')
  assert.equal(parse({ items }, { receiptDate: null }).date, '2026-11-28')
})

test('a date on the receipt that cannot be used is replaced by today', () => {
  const items = [{ itemId: ID_A, quantity: 1, price: 1 }]
  assert.equal(parse({ items }, { receiptDate: '1999-01-01' }).date, '2026-11-28')
  assert.equal(parse({ items }, { receiptDate: '2027-05-01' }).date, '2026-11-28')
  assert.equal(parse({ items }, { receiptDate: 'garbage' }).date, '2026-11-28')
})

test('tomorrow is accepted, to allow for time zones, but next week is not', () => {
  const items = [{ itemId: ID_A, quantity: 1, price: 1 }]
  assert.equal(parse({ date: '2026-11-29', items }).ok, true)
  assert.equal(parse({ date: '2026-12-05', items }).ok, false)
})

test('the earliest date is 1 January 2000', () => {
  const items = [{ itemId: ID_A, quantity: 1, price: 1 }]
  assert.equal(parse({ date: '2000-01-01', items }).ok, true)
  assert.equal(parse({ date: '1999-12-31', items }).ok, false)
})

test('answers that are not an object are refused without throwing', () => {
  for (const body of [undefined, null, 'milk', 42, [], [{ itemId: ID_A }]]) {
    const result = parse(body)
    assert.equal(result.ok, false)
    assert.equal(result.status, 400)
  }
})

test('a price of 0 and a quantity of 0 are both refused', () => {
  assert.equal(parse({ items: [{ itemId: ID_A, quantity: 1, price: 0 }] }).ok, false)
  assert.equal(parse({ items: [{ itemId: ID_A, quantity: 0, price: 1 }] }).ok, false)
})

test('the limits on quantity and price are allowed exactly', () => {
  assert.equal(parse({ items: [{ itemId: ID_A, quantity: 999, price: 100000 }] }).ok, true)
  assert.equal(parse({ items: [{ itemId: ID_A, quantity: 999.5, price: 1 }] }).ok, false)
  assert.equal(parse({ items: [{ itemId: ID_A, quantity: 1, price: 100000.01 }] }).ok, false)
})

// --- purchaseTime ----------------------------------------------------------

test('a past day is filed at midday UTC', () => {
  assert.equal(purchaseTime('2026-11-23', NOW).toISOString(), '2026-11-23T12:00:00.000Z')
})

test('today is filed at midday, or at the current time if midday has not come yet', () => {
  assert.equal(purchaseTime('2026-11-28', new Date('2026-11-28T15:00:00Z')).toISOString(), '2026-11-28T12:00:00.000Z')
  assert.equal(purchaseTime('2026-11-28', NOW).toISOString(), NOW.toISOString())
})

test('tomorrow\'s date (a time zone ahead) is filed at the current time, never in the future', () => {
  assert.equal(purchaseTime('2026-11-29', NOW).toISOString(), NOW.toISOString())
})

// --- positionInHistory -----------------------------------------------------

const entry = (day) => ({ updatedAt: new Date(`${day}T12:00:00Z`) })
const at = (day) => new Date(`${day}T12:00:00Z`).getTime()

test('a purchase goes in front of the first entry that is not newer', () => {
  const history = [entry('2026-11-26'), entry('2026-11-20'), entry('2026-11-10')]
  assert.equal(positionInHistory(history, at('2026-11-27')), 0)
  assert.equal(positionInHistory(history, at('2026-11-23')), 1)
  assert.equal(positionInHistory(history, at('2026-11-15')), 2)
  assert.equal(positionInHistory(history, at('2026-10-01')), 3)
  assert.equal(positionInHistory([], at('2026-10-01')), 0)
})

test('a purchase at the same moment as an entry goes in front of it', () => {
  assert.equal(positionInHistory([entry('2026-11-26'), entry('2026-11-20')], at('2026-11-26')), 0)
})

test('an entry with no usable date counts as the oldest', () => {
  const history = [entry('2026-11-26'), { updatedAt: undefined }, { updatedAt: 'not a date' }]
  assert.equal(positionInHistory(history, at('2001-01-01')), 1)
})

// --- hasReceipt ------------------------------------------------------------

test('an item knows whether a receipt is already in its history', () => {
  const item = { boughtAt: [{ updatedAt: NOW }, { updatedAt: NOW, receipt: ID_A }] }
  assert.equal(hasReceipt(item, ID_A), true)
  assert.equal(hasReceipt(item, ID_A.toUpperCase()), true)
  assert.equal(hasReceipt(item, ID_B), false)
  assert.equal(hasReceipt({ boughtAt: [] }, ID_A), false)
  assert.equal(hasReceipt({}, ID_A), false)
})

// --- recordPurchase --------------------------------------------------------

const anItem = (overrides = {}) => ({
  name: 'Milk',
  brand: 'Peak',
  frequency: 'weekly',
  comment: 'semi-skimmed',
  unitPrice: 2,
  quantity: 1,
  price: 2,
  totalSpent: 10,
  stock: 1,
  boughtAt: [entry('2026-11-26'), entry('2026-11-20')],
  ...overrides,
})

test('a purchase is added the way buying from the shopping list does it', () => {
  const item = anItem()
  recordPurchase(item, { quantity: 2, price: 5, unitPrice: 2.5 }, { receiptId: ID_A, at: new Date(at('2026-11-23')) })

  assert.equal(item.unitPrice, 2.5)
  assert.equal(item.quantity, 2)
  assert.equal(item.price, 5)
  assert.equal(item.totalSpent, 15)
  assert.equal(item.stock, 3)
  assert.equal(item.boughtAt.length, 3)
  assert.deepEqual(item.boughtAt.map((e) => e.updatedAt.toISOString().slice(0, 10)), ['2026-11-26', '2026-11-23', '2026-11-20'])
  assert.deepEqual(item.boughtAt[1], {
    name: 'Milk',
    brand: 'Peak',
    unitPrice: 2.5,
    quantity: 2,
    price: 5,
    frequency: 'weekly',
    comment: 'semi-skimmed',
    updatedAt: new Date(at('2026-11-23')),
    receipt: ID_A,
  })
})

test('the money and the stock are rounded, so repeated receipts do not drift', () => {
  const item = anItem({ totalSpent: 10.1, stock: 0.1, boughtAt: [] })
  recordPurchase(item, { quantity: 0.2, price: 20.2, unitPrice: 101 }, { receiptId: ID_A, at: NOW })
  assert.equal(item.totalSpent, 30.3)
  assert.equal(item.stock, 0.3)
})

test('an item with no spending or stock recorded yet starts from zero', () => {
  const item = anItem({ totalSpent: undefined, stock: undefined, boughtAt: [] })
  recordPurchase(item, { quantity: 2, price: 5, unitPrice: 2.5 }, { receiptId: ID_A, at: NOW })
  assert.equal(item.totalSpent, 5)
  assert.equal(item.stock, 2)
})

test('entries already in the history are not touched or reordered', () => {
  const before = anItem()
  const item = anItem()
  recordPurchase(item, { quantity: 1, price: 1, unitPrice: 1 }, { receiptId: ID_A, at: new Date(at('2026-12-01')) })
  assert.deepEqual(item.boughtAt.slice(1), before.boughtAt)
})
