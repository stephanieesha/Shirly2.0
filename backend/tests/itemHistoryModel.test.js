// These tests use the real item model, so they catch problems that the fake database cannot:
// what mongoose does to the dates of a purchase when the item is saved. There is no database.
// Saving is pointed at a stand-in for the collection, and the update it would send is inspected.

const { test, beforeEach } = require('node:test')
const assert = require('node:assert/strict')
const mongoose = require('mongoose')
const Item = require('../models/itemModel')
const { recordPurchase, purchaseTime } = require('../utils/receiptApproval')

let updates
beforeEach(() => {
  updates = []
  Item.collection.updateOne = async (filter, update) => {
    updates.push(update)
    return { acknowledged: true, matchedCount: 1, modifiedCount: 1 }
  }
})

const noon = (day) => new Date(`${day}T12:00:00Z`)

// An item as it comes out of the database, with two purchases already in its history.
const loadedItem = () => Item.hydrate({
  _id: new mongoose.Types.ObjectId(),
  user: new mongoose.Types.ObjectId(),
  listName: new mongoose.Types.ObjectId(),
  name: 'Milk',
  stock: 2,
  totalSpent: 4,
  __v: 0,
  boughtAt: [
    { name: 'Milk', price: 2, quantity: 1, updatedAt: noon('2026-11-26') },
    { name: 'Milk', price: 2, quantity: 1, updatedAt: noon('2026-11-20') },
  ],
})

const savedHistory = () => {
  assert.equal(updates.length, 1, 'saving the item should send exactly one update')
  return updates[0].$set.boughtAt
}

test('a purchase from an earlier day keeps its date when the item is saved', async () => {
  const item = loadedItem()
  const receiptId = new mongoose.Types.ObjectId()
  recordPurchase(item, { quantity: 1, price: 3, unitPrice: 3 }, { receiptId: receiptId.toString(), at: purchaseTime('2026-11-23', new Date('2026-11-28T10:00:00Z')) })
  await item.save()

  const history = savedHistory()
  assert.deepEqual(history.map((entry) => entry.updatedAt.toISOString()), [
    '2026-11-26T12:00:00.000Z',
    '2026-11-23T12:00:00.000Z',
    '2026-11-20T12:00:00.000Z',
  ])
  assert.equal(history[1].price, 3)
  assert.equal(String(history[1].receipt), receiptId.toString())
})

test('the purchases that were already there keep their dates too', async () => {
  const item = loadedItem()
  recordPurchase(item, { quantity: 1, price: 3, unitPrice: 3 }, { receiptId: new mongoose.Types.ObjectId().toString(), at: noon('2026-11-27') })
  await item.save()

  const dates = savedHistory().map((entry) => entry.updatedAt.toISOString())
  assert.deepEqual(dates, ['2026-11-27T12:00:00.000Z', '2026-11-26T12:00:00.000Z', '2026-11-20T12:00:00.000Z'])
})

test('a purchase recorded without a date is stamped with the time it was made', () => {
  const before = Date.now()
  const item = new Item({
    user: new mongoose.Types.ObjectId(),
    listName: new mongoose.Types.ObjectId(),
    name: 'Milk',
    boughtAt: [{ price: 2 }],
  })
  const stamped = item.boughtAt[0].updatedAt.getTime()
  assert.ok(stamped >= before && stamped <= Date.now(), 'the date is the current time')
})

test('a purchase saved from the shopping list keeps the time it was given', async () => {
  const item = loadedItem()
  const justNow = new Date()
  item.boughtAt.unshift({ name: 'Milk', price: 2, quantity: 1, updatedAt: justNow })
  await item.save()

  const history = savedHistory()
  assert.equal(history[0].updatedAt.getTime(), justNow.getTime())
  assert.equal(history[1].updatedAt.toISOString(), '2026-11-26T12:00:00.000Z')
})
