const { test } = require('node:test')
const assert = require('node:assert/strict')
const mongoose = require('mongoose')
const Receipt = require('../models/receiptModel')

const receipt = (status) => new Receipt({
  user: new mongoose.Types.ObjectId(),
  mediaType: 'image/jpeg',
  sizeBytes: 1000,
  status,
})

test('a receipt can be uploaded, read, failed or approved', () => {
  for (const status of ['uploaded', 'read', 'failed', 'approved']) {
    assert.equal(receipt(status).validateSync(), undefined, status)
  }
})

test('any other status is not valid', () => {
  assert.ok(receipt('saved').validateSync().errors.status)
})

test('a receipt that is not approved has no approval time', () => {
  assert.equal(receipt('read').approvedAt, null)
})
