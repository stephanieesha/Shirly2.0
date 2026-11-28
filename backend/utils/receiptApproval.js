// What happens when the person approves a receipt: the lines they confirmed are checked, and
// each one is added to the history of the item it belongs to. Kept free of Express and the
// database so the rules are easy to test.

const { validDate, toNumber, round, MAX_ITEMS, MAX_QUANTITY, MAX_PRICE } = require('./receiptValidation')

// Nothing earlier than this is accepted as a receipt date.
const EARLIEST_DATE = '2000-01-01'

const isObjectId = (value) => typeof value === 'string' && /^[0-9a-f]{24}$/i.test(value)

const sameId = (a, b) => String(a).toLowerCase() === String(b).toLowerCase()

const today = (now) => now.toISOString().slice(0, 10)

const usableDate = (value, now) => {
  const date = validDate(value, now)
  return date && date >= EARLIEST_DATE ? date : null
}

// Checks what the review screen sent: { date, items: [{ itemId, quantity, price }] }, where
// price is the whole line's price. A removed line is simply not in the list. Lines for the same
// item are added together, so one receipt makes one purchase per item.
//
// Returns { ok: true, date, purchases: [{ itemId, quantity, price, unitPrice }] }
// or { ok: false, status, message }.
const parseApproval = (body, { receiptDate = null, now = new Date() } = {}) => {
  const data = body && typeof body === 'object' && !Array.isArray(body) ? body : {}
  const refuse = (message) => ({ ok: false, status: 400, message })

  const lines = Array.isArray(data.items) ? data.items : []
  if (lines.length === 0) return refuse('Keep at least one line to save.')
  if (lines.length > MAX_ITEMS) return refuse(`A receipt can have at most ${MAX_ITEMS} lines.`)

  // No date sent: use the one printed on the receipt, and if there is none, today.
  let date
  if (data.date === undefined || data.date === null || data.date === '') {
    date = usableDate(receiptDate, now) || today(now)
  } else {
    date = usableDate(data.date, now)
    if (!date) return refuse('Enter a valid receipt date that is not in the future.')
  }

  const merged = []
  for (const line of lines) {
    const source = line && typeof line === 'object' ? line : {}
    if (!isObjectId(source.itemId)) {
      return refuse('Choose one of your items for every line, or remove the line.')
    }
    const quantity = toNumber(source.quantity)
    if (!(quantity > 0) || quantity > MAX_QUANTITY) {
      return refuse(`Quantity must be more than 0 and no more than ${MAX_QUANTITY}.`)
    }
    const price = toNumber(source.price)
    if (!(price > 0) || price > MAX_PRICE) {
      return refuse(`Price must be more than 0 and no more than ${MAX_PRICE}.`)
    }
    const same = merged.find((purchase) => sameId(purchase.itemId, source.itemId))
    if (same) {
      same.quantity += quantity
      same.price += price
    } else {
      merged.push({ itemId: source.itemId, quantity, price })
    }
  }

  const purchases = merged.map((purchase) => {
    const quantity = round(purchase.quantity, 3)
    const price = round(purchase.price, 2)
    return { itemId: purchase.itemId, quantity, price, unitPrice: round(price / quantity, 2) }
  })
  return { ok: true, date, purchases }
}

// The moment a purchase is filed under. A receipt only has a date, so a past day is filed at
// midday UTC, which is the same calendar day in nearly every time zone. It is never later than
// now, so a receipt dated "today" does not end up in the future.
const purchaseTime = (date, now) => new Date(Math.min(Date.parse(`${date}T12:00:00Z`), now.getTime()))

const timeOf = (entry) => {
  const time = new Date(entry && entry.updatedAt).getTime()
  return Number.isFinite(time) ? time : 0
}

// Where a purchase made at `time` goes in a history that is kept newest first: in front of the
// first entry that is not newer. Entries that are already there are not moved.
const positionInHistory = (history, time) => {
  const index = history.findIndex((entry) => timeOf(entry) <= time)
  return index === -1 ? history.length : index
}

// True when this receipt has already been added to the item's history.
const hasReceipt = (item, receiptId) =>
  (item.boughtAt || []).some((entry) => entry.receipt && sameId(entry.receipt, receiptId))

// Adds one purchase to an item the way buying it from the shopping list does: the latest price
// and quantity are remembered, the money is added to what was spent, the quantity to the stock,
// and the purchase goes into the history. The item keeps its own name, brand, frequency and
// comment, because the receipt's wording is not the person's. Saving is left to the caller.
const recordPurchase = (item, purchase, { receiptId, at }) => {
  item.unitPrice = purchase.unitPrice
  item.quantity = purchase.quantity
  item.price = purchase.price
  item.totalSpent = round((item.totalSpent || 0) + purchase.price, 2)
  item.stock = round((item.stock || 0) + purchase.quantity, 3)
  item.boughtAt.splice(positionInHistory(item.boughtAt, at.getTime()), 0, {
    name: item.name,
    brand: item.brand,
    unitPrice: purchase.unitPrice,
    quantity: purchase.quantity,
    price: purchase.price,
    frequency: item.frequency,
    comment: item.comment,
    updatedAt: at,
    receipt: receiptId,
  })
}

module.exports = {
  EARLIEST_DATE,
  isObjectId,
  sameId,
  parseApproval,
  purchaseTime,
  positionInHistory,
  hasReceipt,
  recordPurchase,
}
