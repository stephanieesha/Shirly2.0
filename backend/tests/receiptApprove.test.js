// Approving a receipt: the lines the person confirmed are saved to the history of their items.
// The database is a fake that hands out copies, so a change only counts once save() has worked.

const { test, afterEach } = require('node:test')
const assert = require('node:assert/strict')
const { oid, files, FakeReceipts, FakeItems, makeItem, sampleReading, startApp, approve, upload } = require('./helpers')

const originalConsoleError = console.error
let app
afterEach(async () => {
  console.error = originalConsoleError
  if (app) await app.close()
  app = null
})

const NOW = new Date('2026-11-28T10:00:00Z')
const clock = () => NOW

// Ids with letters in them, so a test can tell an upper case id from a lower case one.
const MILK = oid(0xa1)
const BREAD = oid(0xb2)
const EGGS = oid(0xc3) // switched off
const BUTTER = oid(0xd4) // belongs to someone else

const noon = (day) => new Date(`${day}T12:00:00Z`)

// Ada has a receipt that was read, two items to put it on, and the ones she must not be able to use.
const setup = async ({ receipt = {}, items } = {}) => {
  const receipts = new FakeReceipts(clock)
  const row = receipts.seed({
    user: 'ada',
    status: 'read',
    store: 'Corner Shop',
    receiptDate: '2026-11-23',
    total: 8.5,
    items: [
      { name: 'Milk 1L', quantity: 1, unitPrice: 2.5, price: 2.5, itemId: MILK, matchConfidence: 'exact' },
      { name: 'Bread', quantity: 2, unitPrice: 3, price: 6, itemId: BREAD, matchConfidence: 'close' },
    ],
    ...receipt,
  })
  const stock = new FakeItems(items || [
    makeItem({ _id: MILK, name: 'Milk' }),
    makeItem({ _id: BREAD, name: 'Brown bread', brand: '', unitPrice: 3, price: 3, totalSpent: 30, stock: 0, frequency: 'Every 3 days', comment: '' }),
    makeItem({ _id: EGGS, name: 'Eggs', itemDisabled: true }),
    makeItem({ _id: BUTTER, user: 'ben', name: 'Butter' }),
  ])
  app = await startApp({ receipts, items: stock, now: clock })
  return { receipts, receipt: row, stock }
}

const rowOf = (stock, id) => stock.rows.find((row) => row._id === id)
const dates = (item) => item.boughtAt.map((entry) => entry.updatedAt.toISOString().slice(0, 10))

// --- Saving a good receipt -------------------------------------------------

test('approving saves each line as a purchase on its item', async () => {
  const { receipt, stock } = await setup()
  const { status, body } = await approve(app, receipt._id, {
    items: [
      { itemId: MILK, quantity: 2, price: 5 },
      { itemId: BREAD, quantity: 1, price: 3.5 },
    ],
  })

  assert.equal(status, 200)
  assert.equal(body.receipt.status, 'approved')
  assert.equal(body.receipt.date, '2026-11-23')
  assert.equal(body.total, 8.5)
  assert.deepEqual(
    body.saved.map((line) => [line.name, line.quantity, line.price]),
    [['Milk', 2, 5], ['Brown bread', 1, 3.5]]
  )

  const milk = rowOf(stock, MILK)
  assert.equal(milk.boughtAt.length, 1)
  const purchase = milk.boughtAt[0]
  assert.equal(purchase.quantity, 2)
  assert.equal(purchase.price, 5)
  assert.equal(purchase.unitPrice, 2.5)
  assert.equal(purchase.receipt, receipt._id)
  assert.equal(purchase.updatedAt.toISOString(), '2026-11-23T12:00:00.000Z')

  // The item remembers the latest price and quantity, and the money and stock add up.
  assert.equal(milk.unitPrice, 2.5)
  assert.equal(milk.quantity, 2)
  assert.equal(milk.price, 5)
  assert.equal(milk.totalSpent, 15)
  assert.equal(milk.stock, 3)

  const bread = rowOf(stock, BREAD)
  assert.equal(bread.boughtAt.length, 1)
  assert.equal(bread.totalSpent, 33.5)
  assert.equal(bread.stock, 1)
})

test('the saved numbers are the ones from the review screen, not the first reading', async () => {
  const { receipt, stock } = await setup()
  await approve(app, receipt._id, { items: [{ itemId: MILK, quantity: 4, price: 9.99 }] })

  const purchase = rowOf(stock, MILK).boughtAt[0]
  assert.equal(purchase.quantity, 4)
  assert.equal(purchase.price, 9.99)
  assert.equal(purchase.unitPrice, 2.5)
})

test('the item keeps its own name, brand, frequency and comment', async () => {
  const { receipt, stock } = await setup()
  await approve(app, receipt._id, { items: [{ itemId: MILK, quantity: 1, price: 2.5 }] })

  const milk = rowOf(stock, MILK)
  assert.equal(milk.name, 'Milk')
  assert.equal(milk.brand, 'Peak')
  assert.equal(milk.frequency, 'weekly')
  assert.equal(milk.comment, 'semi-skimmed')
  const purchase = milk.boughtAt[0]
  assert.equal(purchase.name, 'Milk')
  assert.equal(purchase.brand, 'Peak')
  assert.equal(purchase.frequency, 'weekly')
  assert.equal(purchase.comment, 'semi-skimmed')
})

test('a line that was removed on the review screen is not saved', async () => {
  const { receipt, stock } = await setup()
  const { status } = await approve(app, receipt._id, { items: [{ itemId: MILK, quantity: 1, price: 2.5 }] })

  assert.equal(status, 200)
  assert.deepEqual(stock.saved, [MILK])
  const bread = rowOf(stock, BREAD)
  assert.equal(bread.boughtAt.length, 0)
  assert.equal(bread.totalSpent, 30)
  assert.equal(bread.stock, 0)
})

test('two lines for the same item are saved as one purchase', async () => {
  const { receipt, stock } = await setup()
  const { body } = await approve(app, receipt._id, {
    items: [
      { itemId: MILK, quantity: 1, price: 2.5 },
      { itemId: MILK.toUpperCase(), quantity: 2, price: 5.25 },
    ],
  })

  const milk = rowOf(stock, MILK)
  assert.equal(milk.boughtAt.length, 1)
  assert.equal(milk.boughtAt[0].quantity, 3)
  assert.equal(milk.boughtAt[0].price, 7.75)
  assert.equal(milk.boughtAt[0].unitPrice, 2.58)
  assert.equal(milk.totalSpent, 17.75)
  assert.equal(body.saved.length, 1)
  assert.deepEqual(stock.saved, [MILK])
})

test('numbers sent as text are accepted', async () => {
  const { receipt, stock } = await setup()
  const { status } = await approve(app, receipt._id, { items: [{ itemId: MILK, quantity: '2', price: '5.00' }] })

  assert.equal(status, 200)
  assert.equal(rowOf(stock, MILK).boughtAt[0].price, 5)
})

test('the receipt is marked approved and keeps what was read from it', async () => {
  const { receipt } = await setup()
  await approve(app, receipt._id, { items: [{ itemId: MILK, quantity: 9, price: 90 }] })

  assert.equal(receipt.status, 'approved')
  assert.equal(receipt.approvedAt.toISOString(), NOW.toISOString())
  assert.equal(receipt.items.length, 2)
  assert.equal(receipt.items[0].name, 'Milk 1L')
  assert.equal(receipt.items[0].price, 2.5)
})

// --- The date --------------------------------------------------------------

const history = (...days) => days.map((day) => ({ name: 'Milk', quantity: 1, price: 2, unitPrice: 2, updatedAt: noon(day) }))

const filedAmong = async (receiptDate, existing) => {
  const { receipt, stock } = await setup({
    receipt: { receiptDate },
    items: [makeItem({ _id: MILK, boughtAt: history(...existing) })],
  })
  const { status } = await approve(app, receipt._id, { items: [{ itemId: MILK, quantity: 1, price: 2.5 }] })
  assert.equal(status, 200)
  return dates(rowOf(stock, MILK))
}

test('the purchase goes into the history by its date, newest first', async () => {
  assert.deepEqual(await filedAmong('2026-11-23', ['2026-11-26', '2026-11-20']), ['2026-11-26', '2026-11-23', '2026-11-20'])
})

test('a receipt newer than everything else goes to the front of the history', async () => {
  assert.deepEqual(await filedAmong('2026-11-27', ['2026-11-26', '2026-11-20']), ['2026-11-27', '2026-11-26', '2026-11-20'])
})

test('a receipt older than everything else goes to the end, and the last bought date does not change', async () => {
  assert.deepEqual(await filedAmong('2026-10-01', ['2026-11-26', '2026-11-20']), ['2026-11-26', '2026-11-20', '2026-10-01'])
})

test('the first purchase of an item makes a history of one', async () => {
  assert.deepEqual(await filedAmong('2026-11-23', []), ['2026-11-23'])
})

test('a receipt dated today is filed at the current time, not later', async () => {
  const { receipt, stock } = await setup({ receipt: { receiptDate: '2026-11-28' } })
  await approve(app, receipt._id, { items: [{ itemId: MILK, quantity: 1, price: 2.5 }] })

  assert.equal(rowOf(stock, MILK).boughtAt[0].updatedAt.toISOString(), NOW.toISOString())
})

test('a date sent with the approval replaces the date on the receipt', async () => {
  const { receipt, stock } = await setup()
  const { body } = await approve(app, receipt._id, { date: '2026-11-20', items: [{ itemId: MILK, quantity: 1, price: 2.5 }] })

  assert.equal(body.receipt.date, '2026-11-20')
  assert.equal(rowOf(stock, MILK).boughtAt[0].updatedAt.toISOString(), '2026-11-20T12:00:00.000Z')
})

test('with no date on the receipt or in the answer, today is used', async () => {
  const { receipt, stock } = await setup({ receipt: { receiptDate: null } })
  const { body } = await approve(app, receipt._id, { items: [{ itemId: MILK, quantity: 1, price: 2.5 }] })

  assert.equal(body.receipt.date, '2026-11-28')
  assert.equal(rowOf(stock, MILK).boughtAt[0].updatedAt.toISOString(), NOW.toISOString())
})

test('a date that is not real, too old or in the future is refused', async () => {
  const { receipt, stock } = await setup()
  for (const date of ['2026-13-40', '2026-02-30', '2026-12-05', '1999-12-31', 'yesterday', 20261123, '23/11/2026']) {
    const { status, body } = await approve(app, receipt._id, { date, items: [{ itemId: MILK, quantity: 1, price: 2.5 }] })
    assert.equal(status, 400, `${date} should be refused`)
    assert.equal(body.message, 'Enter a valid receipt date that is not in the future.')
  }
  assert.deepEqual(stock.saved, [])
  assert.equal(receipt.status, 'read')
})

// --- Saving only once ------------------------------------------------------

test('a receipt that was already approved is not saved again', async () => {
  const { receipt, stock } = await setup()
  const lines = { items: [{ itemId: MILK, quantity: 2, price: 5 }] }
  assert.equal((await approve(app, receipt._id, lines)).status, 200)
  const again = await approve(app, receipt._id, lines)

  assert.equal(again.status, 409)
  assert.equal(again.body.message, 'This receipt was already saved to your history.')
  const milk = rowOf(stock, MILK)
  assert.equal(milk.boughtAt.length, 1)
  assert.equal(milk.totalSpent, 15)
  assert.equal(milk.stock, 3)
})

test('two clicks at the same moment save the receipt once', async () => {
  const { receipts, receipt, stock } = await setup()
  // Hold both requests after they have looked at the receipt, so both see it as not yet approved.
  let arrived = 0
  let open
  const gate = new Promise((resolve) => { open = resolve })
  const find = receipts.findOne.bind(receipts)
  receipts.findOne = async (query) => {
    const row = await find(query)
    arrived += 1
    if (arrived === 2) open()
    await gate
    return row
  }
  const lines = { items: [{ itemId: MILK, quantity: 2, price: 5 }] }
  const results = await Promise.all([approve(app, receipt._id, lines), approve(app, receipt._id, lines)])

  assert.deepEqual(results.map((result) => result.status).sort(), [200, 409])
  const milk = rowOf(stock, MILK)
  assert.equal(milk.boughtAt.length, 1)
  assert.equal(milk.totalSpent, 15)
  assert.deepEqual(stock.saved, [MILK])
})

test('when saving fails the receipt can be tried again, and nothing is counted twice', async () => {
  console.error = () => {}
  const { receipt, stock } = await setup()
  const lines = {
    items: [
      { itemId: MILK, quantity: 2, price: 5 },
      { itemId: BREAD, quantity: 1, price: 3.5 },
    ],
  }
  stock.failNextSaveOf = BREAD
  const first = await approve(app, receipt._id, lines)

  assert.equal(first.status, 500)
  assert.equal(first.body.message, 'Could not save this receipt to your history. Try again.')
  assert.equal(receipt.status, 'read', 'the receipt is given back')
  assert.equal(receipt.approvedAt, null)
  assert.deepEqual(stock.saved, [MILK], 'only the first item was saved')

  const second = await approve(app, receipt._id, lines)
  assert.equal(second.status, 200)
  assert.deepEqual(stock.saved, [MILK, BREAD])
  const milk = rowOf(stock, MILK)
  assert.equal(milk.boughtAt.length, 1, 'the item saved the first time is not added again')
  assert.equal(milk.totalSpent, 15)
  assert.equal(milk.stock, 3)
  assert.equal(rowOf(stock, BREAD).boughtAt.length, 1)
  assert.equal(receipt.status, 'approved')
})

// --- Whose receipt and whose items ----------------------------------------

test('someone else\'s receipt cannot be approved', async () => {
  const { receipt, stock } = await setup({ receipt: { user: 'ben' } })
  const { status, body } = await approve(app, receipt._id, { items: [{ itemId: MILK, quantity: 1, price: 2.5 }] })

  assert.equal(status, 404)
  assert.equal(body.message, 'Receipt not found.')
  assert.deepEqual(stock.saved, [])
  assert.equal(receipt.status, 'read')
})

test('a receipt that does not exist, or an id that is not an id, is not found', async () => {
  await setup()
  for (const id of [oid(999999), 'abc', '123']) {
    const { status, body } = await approve(app, id, { items: [{ itemId: MILK, quantity: 1, price: 2.5 }] })
    assert.equal(status, 404, id)
    assert.equal(body.message, 'Receipt not found.')
  }
})

test('a receipt that was never read has nothing to save', async () => {
  for (const state of ['failed', 'uploaded']) {
    const { receipt, stock } = await setup({ receipt: { status: state } })
    const { status, body } = await approve(app, receipt._id, { items: [{ itemId: MILK, quantity: 1, price: 2.5 }] })

    assert.equal(status, 409, state)
    assert.equal(body.message, 'This receipt was not read, so there is nothing to save.')
    assert.deepEqual(stock.saved, [])
    await app.close()
  }
  app = null
})

test('a line cannot go on an item that belongs to someone else', async () => {
  const { receipt, stock } = await setup()
  const { status, body } = await approve(app, receipt._id, {
    items: [
      { itemId: MILK, quantity: 1, price: 2.5 },
      { itemId: BUTTER, quantity: 1, price: 4 },
    ],
  })

  assert.equal(status, 400)
  assert.equal(body.message, 'One of the items is no longer on your lists. Choose another item or remove the line.')
  assert.deepEqual(stock.saved, [], 'nothing is saved, not even the good line')
  assert.equal(receipt.status, 'read')
})

test('a line cannot go on an item that is switched off, or on one that does not exist', async () => {
  const { receipt, stock } = await setup()
  for (const itemId of [EGGS, oid(424242)]) {
    const { status, body } = await approve(app, receipt._id, { items: [{ itemId, quantity: 1, price: 2.5 }] })
    assert.equal(status, 400)
    assert.match(body.message, /no longer on your lists/)
  }
  assert.deepEqual(stock.saved, [])
  assert.equal(receipt.status, 'read')
})

test('only the person\'s own login can approve', async () => {
  const { receipt, stock } = await setup()
  const { status } = await approve(app, receipt._id, { items: [{ itemId: MILK, quantity: 1, price: 2.5 }] }, { user: null })

  assert.equal(status, 401)
  assert.deepEqual(stock.saved, [])
})

// --- What is refused -------------------------------------------------------

const refused = async (body, message) => {
  const { receipt, stock } = await setup()
  const result = await approve(app, receipt._id, body)
  assert.equal(result.status, 400, JSON.stringify(body))
  assert.equal(result.body.message, message)
  assert.deepEqual(stock.saved, [])
  assert.equal(receipt.status, 'read', 'a refused answer does not use up the receipt')
  await app.close()
  app = null
}

test('an answer with no lines is refused', async () => {
  const message = 'Keep at least one line to save.'
  await refused({ items: [] }, message)
  await refused({}, message)
  await refused({ items: 'milk' }, message)
})

test('more than 100 lines are refused', async () => {
  const lines = Array.from({ length: 101 }, () => ({ itemId: MILK, quantity: 1, price: 1 }))
  await refused({ items: lines }, 'A receipt can have at most 100 lines.')
})

test('a line with no item chosen is refused', async () => {
  const message = 'Choose one of your items for every line, or remove the line.'
  await refused({ items: [{ quantity: 1, price: 2 }] }, message)
  await refused({ items: [{ itemId: null, quantity: 1, price: 2 }] }, message)
  await refused({ items: [{ itemId: 'milk', quantity: 1, price: 2 }] }, message)
  await refused({ items: [{ itemId: { $ne: null }, quantity: 1, price: 2 }] }, message)
  await refused({ items: [null] }, message)
})

test('a quantity that is not a sensible number is refused', async () => {
  const message = 'Quantity must be more than 0 and no more than 999.'
  for (const quantity of [0, -1, 1000, 'abc', '', null, undefined, [2]]) {
    await refused({ items: [{ itemId: MILK, quantity, price: 2 }] }, message)
  }
})

test('a price that is not a sensible number is refused', async () => {
  const message = 'Price must be more than 0 and no more than 100000.'
  for (const price of [0, -2, 100001, 'x', '', null, undefined, [3]]) {
    await refused({ items: [{ itemId: MILK, quantity: 1, price }] }, message)
  }
})

// --- Works after a real upload --------------------------------------------

test('a receipt that was just uploaded and read can be approved with the ids from the upload', async () => {
  const receipts = new FakeReceipts(clock)
  const stock = new FakeItems([
    makeItem({ _id: MILK, name: 'Milk' }),
    makeItem({ _id: BREAD, name: 'Brown bread' }),
  ])
  app = await startApp({ receipts, items: stock, readReceipt: async () => sampleReading(), now: clock })

  const read = await upload(app, { bytes: files.jpeg })
  assert.equal(read.status, 201)
  const lines = read.body.receipt.items.map((line) => ({
    itemId: line.match.itemId,
    quantity: line.quantity,
    price: line.price,
  }))
  const { status, body } = await approve(app, read.body.receipt.id, { items: lines })

  assert.equal(status, 200)
  assert.equal(body.total, 8.5)
  assert.equal(rowOf(stock, MILK).boughtAt[0].price, 2.5)
  assert.equal(rowOf(stock, BREAD).boughtAt[0].quantity, 2)
})
