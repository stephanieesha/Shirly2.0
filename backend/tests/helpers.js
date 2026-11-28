// Shared setup for the receipt tests: a fake database, a small test app, and sample files.
// Nothing here needs MongoDB, the network or an API key.

const express = require('express')
const { errorHandler } = require('../middleware/errorMiddleware')
const { createReceiptRouter } = require('../routes/receiptRoutes')
const { createUploadReceipt } = require('../middleware/uploadReceipt')

const HOUR = 60 * 60 * 1000

// A 24-character id, the shape of a real database id.
const oid = (n) => Number(n).toString(16).padStart(24, '0')

const zeros = (n) => Buffer.alloc(n)
const files = {
  jpeg: Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), zeros(40)]),
  png: Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), zeros(40)]),
  webp: Buffer.concat([Buffer.from('RIFF'), zeros(4), Buffer.from('WEBP'), zeros(40)]),
  heic: Buffer.concat([zeros(4), Buffer.from('ftypheic'), zeros(40)]),
  pdf: Buffer.from('%PDF-1.4 not a photo, just some text that is long enough'),
  text: Buffer.from('this is not an image at all, only some plain text'),
}

// The real database refuses an id that is not 24 hex characters, by throwing a CastError.
const checkId = (id) => {
  if (!/^[0-9a-f]{24}$/i.test(String(id))) {
    const error = new Error(`Cast to ObjectId failed for value "${id}"`)
    error.name = 'CastError'
    throw error
  }
}

// Does a stored row match a simple query on _id, user and status?
const rowMatches = (row, query) =>
  (query._id === undefined || String(row._id) === String(query._id)) &&
  (query.user === undefined || String(row.user) === String(query.user)) &&
  (query.status === undefined || row.status === query.status)

// Just enough of a mongoose model for the code under test: create, find, findOne,
// findOneAndUpdate, updateOne, deleteOne.
class FakeReceipts {
  constructor(now = () => new Date()) {
    this.rows = []
    this.nextId = 1
    this.now = now
  }

  seed(row) {
    const saved = { _id: oid(this.nextId++), status: 'read', createdAt: this.now(), ...row }
    this.rows.push(saved)
    return saved
  }

  async create(data) {
    const row = { _id: oid(this.nextId++), createdAt: this.now(), save: async () => {}, ...data }
    this.rows.push(row)
    return row
  }

  async find(query) {
    return this.rows.filter((row) =>
      String(row.user) === String(query.user) &&
      (!query.createdAt || row.createdAt >= query.createdAt.$gte) &&
      (!query.status || row.status !== query.status.$ne))
  }

  async deleteOne({ _id }) {
    this.rows = this.rows.filter((row) => row._id !== _id)
  }

  async findOne(query) {
    if (query._id !== undefined) checkId(query._id)
    return this.rows.find((row) => rowMatches(row, query)) || null
  }

  // Like the database, finding and changing the row is one step: of two callers asking for the
  // same row at the same moment, only one gets it.
  async findOneAndUpdate(query, update) {
    const row = this.rows.find((candidate) => rowMatches(candidate, query))
    if (!row) return null
    Object.assign(row, update.$set)
    return row
  }

  async updateOne(query, update) {
    const row = this.rows.find((candidate) => rowMatches(candidate, query))
    if (row) Object.assign(row, update.$set)
  }
}

// Just enough of the items model: the person's own items, with the switched-off ones filtered out.
// Like the database it hands out copies, so a change only counts once save() has worked.
class FakeItems {
  constructor(rows = []) {
    this.rows = rows
    this.queries = []
    this.saved = [] // ids of the items that were saved, in order
    this.failNextSaveOf = null // an item id whose next save should fail
  }

  async find(query) {
    this.queries.push(query)
    if (query._id && query._id.$in) query._id.$in.forEach(checkId)
    const ids = query._id && query._id.$in ? query._id.$in.map((id) => String(id).toLowerCase()) : null
    return this.rows
      .filter((row) =>
        (query.user === undefined || String(row.user) === String(query.user)) &&
        (query.itemDisabled === undefined || Boolean(row.itemDisabled) === query.itemDisabled) &&
        (!ids || ids.includes(String(row._id).toLowerCase())))
      .map((row) => this.load(row))
  }

  load(row) {
    const copy = structuredClone(row)
    copy.save = async () => {
      if (this.failNextSaveOf !== null && String(copy._id) === String(this.failNextSaveOf)) {
        this.failNextSaveOf = null
        throw new Error('database unavailable')
      }
      const { save, ...data } = copy
      Object.keys(row).forEach((key) => delete row[key])
      Object.assign(row, structuredClone(data))
      this.saved.push(String(copy._id))
    }
    return copy
  }
}

// An item as the person has it, with the fields the approval step reads and writes.
const makeItem = (overrides = {}) => ({
  _id: oid(1000),
  user: 'ada',
  listName: oid(2000),
  name: 'Milk',
  brand: 'Peak',
  unitPrice: 2,
  quantity: 1,
  price: 2,
  frequency: 'weekly',
  comment: 'semi-skimmed',
  totalSpent: 10,
  stock: 1,
  itemDisabled: false,
  boughtAt: [],
  ...overrides,
})

// What the AI reader returns by default: a small, valid receipt.
const sampleReading = () => ({
  looks_like_receipt: true,
  store: 'Corner Shop',
  date: '2026-11-23',
  total: 8.5,
  items: [
    { name: 'Milk 1L', quantity: 1, price: 2.5 },
    { name: 'Bread', quantity: 2, price: 6 },
  ],
})

// The login check is replaced by a header, so a test can be "logged in" as any user.
const fakeProtect = (calls = { count: 0 }) => (req, res, next) => {
  calls.count += 1
  const id = req.headers['x-test-user']
  if (!id) {
    res.status(401)
    return next(new Error('Token Authorized'))
  }
  req.user = { _id: id }
  next()
}

const startApp = async ({ receipts, items = new FakeItems(), readReceipt = async () => sampleReading(), maxBytes, now, protectRoute, ...extra } = {}) => {
  const app = express()
  app.use(express.json())
  app.use('/api/receipts', createReceiptRouter({
    protectRoute: protectRoute || fakeProtect(),
    Receipt: receipts,
    Item: items,
    readReceipt,
    upload: createUploadReceipt({ maxBytes: maxBytes || 1024 * 1024 }),
    now,
    ...extra,
  }))
  app.use(errorHandler)
  const server = await new Promise((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s))
  })
  return {
    url: `http://127.0.0.1:${server.address().port}/api/receipts`,
    close: () => new Promise((resolve) => server.close(resolve)),
  }
}

// Sends a file the way the browser does: a multipart form with the photo in "receipt".
const upload = async (app, { bytes, name = 'receipt.jpg', type = 'image/jpeg', field = 'receipt', user = 'ada' } = {}) => {
  const form = new FormData()
  if (bytes) form.append(field, new Blob([bytes], { type }), name)
  const headers = user ? { 'x-test-user': user } : {}
  const response = await fetch(app.url, { method: 'POST', body: form, headers })
  return { status: response.status, body: await response.json() }
}

// Sends the review screen's answer: the confirmed lines of one receipt.
const approve = async (app, id, body, { user = 'ada' } = {}) => {
  const headers = { 'content-type': 'application/json' }
  if (user) headers['x-test-user'] = user
  const response = await fetch(`${app.url}/${id}/approve`, { method: 'POST', headers, body: JSON.stringify(body) })
  return { status: response.status, body: await response.json() }
}

module.exports = {
  HOUR,
  oid,
  files,
  FakeReceipts,
  FakeItems,
  makeItem,
  sampleReading,
  fakeProtect,
  startApp,
  upload,
  approve,
}
