import { toReviewLines, lineProblem, linesTotal, buildAnswer } from './reviewLines'

const exact = { itemId: 'm1', listId: 'l1', name: 'Milk', confidence: 'exact' }
const close = { itemId: 'b1', listId: 'l1', name: 'Brown bread', confidence: 'close' }

const readReceipt = () => ({
  items: [
    { name: 'Milk 1L', quantity: 1, unitPrice: 2.5, price: 2.5, issues: [], match: exact },
    { name: 'Bread', quantity: 2, unitPrice: 3, price: 6, issues: ['Quantity was unclear, so it was set to 1.'], match: close },
    { name: 'Mystery', quantity: 1, unitPrice: 1, price: 1, match: null },
  ],
})

describe('toReviewLines', () => {
  it('makes one editable line for each line that was read, in order', () => {
    const lines = toReviewLines(readReceipt())
    expect(lines.map((line) => line.name)).toEqual(['Milk 1L', 'Bread', 'Mystery'])
    expect(lines.map((line) => line.key)).toEqual([0, 1, 2])
  })

  it('starts each line on the item it was matched to, and keeps the numbers as text', () => {
    const [milk, bread, mystery] = toReviewLines(readReceipt())
    expect(milk).toMatchObject({ itemId: 'm1', suggestion: 'Milk', quantity: '1', price: '2.5' })
    expect(bread).toMatchObject({ itemId: 'b1', suggestion: 'Brown bread', quantity: '2', price: '6' })
    expect(mystery).toMatchObject({ itemId: '', suggestion: '' })
  })

  it('trusts an exact match, but not a close one until it has been checked', () => {
    const [milk, bread, mystery] = toReviewLines(readReceipt())
    expect(milk.checked).toBe(true)
    expect(bread.checked).toBe(false)
    expect(mystery.checked).toBe(true)
  })

  it('keeps the notes made when the line was read, and copes with a line that has none', () => {
    const [milk, bread, mystery] = toReviewLines(readReceipt())
    expect(milk.issues).toEqual([])
    expect(bread.issues).toEqual(['Quantity was unclear, so it was set to 1.'])
    expect(mystery.issues).toEqual([])
  })

  it('gives nothing back for a receipt with no lines', () => {
    expect(toReviewLines({ items: [] })).toEqual([])
    expect(toReviewLines({})).toEqual([])
  })
})

describe('lineProblem', () => {
  const good = () => ({ itemId: 'm1', checked: true, quantity: '2', price: '5' })

  it('has nothing to say about a good line', () => {
    expect(lineProblem(good())).toBeNull()
  })

  it('asks for an item when none is chosen', () => {
    expect(lineProblem({ ...good(), itemId: '' })).toBe('Choose an item for this line, or remove it.')
  })

  it('asks the person to check a close match', () => {
    expect(lineProblem({ ...good(), checked: false })).toBe('Check that this is the right item.')
  })

  it('refuses a quantity that is empty, zero, negative, too big or not a number', () => {
    for (const quantity of ['', '  ', '0', '-1', '1000', 'abc', '1e999']) {
      expect(lineProblem({ ...good(), quantity })).toBe('Quantity must be more than 0 and no more than 999.')
    }
  })

  it('accepts a fractional quantity, and the biggest allowed one', () => {
    expect(lineProblem({ ...good(), quantity: '0.75' })).toBeNull()
    expect(lineProblem({ ...good(), quantity: '999' })).toBeNull()
  })

  it('refuses a price that is empty, zero, negative, too big or not a number', () => {
    for (const price of ['', '0', '0.00', '-3', '100001', 'free']) {
      expect(lineProblem({ ...good(), price })).toBe('Enter the price for this line.')
    }
  })

  it('accepts the biggest allowed price', () => {
    expect(lineProblem({ ...good(), price: '100000' })).toBeNull()
  })

  it('reports the item first, then the check, then the quantity, then the price', () => {
    const bad = { itemId: '', checked: false, quantity: '0', price: '0' }
    expect(lineProblem(bad)).toMatch(/Choose an item/)
    expect(lineProblem({ ...bad, itemId: 'm1' })).toMatch(/Check that/)
    expect(lineProblem({ ...bad, itemId: 'm1', checked: true })).toMatch(/Quantity/)
    expect(lineProblem({ ...bad, itemId: 'm1', checked: true, quantity: '1' })).toMatch(/price/)
  })
})

describe('linesTotal', () => {
  it('adds up the prices, to the penny', () => {
    expect(linesTotal([{ price: '0.1' }, { price: '0.2' }])).toBe(0.3)
    expect(linesTotal([{ price: '1.1' }, { price: '2.2' }, { price: '8.2' }])).toBe(11.5)
  })

  it('leaves out a price that is not a usable number', () => {
    expect(linesTotal([{ price: '5' }, { price: '' }, { price: 'x' }, { price: '-2' }, { price: '0' }])).toBe(5)
  })

  it('is 0 when there are no lines', () => {
    expect(linesTotal([])).toBe(0)
  })
})

describe('buildAnswer', () => {
  it('sends the date and, for each line kept, the item with its quantity and price as numbers', () => {
    const lines = [
      { key: 0, name: 'Milk 1L', itemId: 'm1', quantity: '2', price: '5.50' },
      { key: 2, name: 'Bread', itemId: 'b1', quantity: '0.5', price: '3' },
    ]
    expect(buildAnswer(lines, '2026-11-23')).toEqual({
      date: '2026-11-23',
      items: [
        { itemId: 'm1', quantity: 2, price: 5.5 },
        { itemId: 'b1', quantity: 0.5, price: 3 },
      ],
    })
  })

  it('sends only what the server needs, not the names or notes', () => {
    const [sent] = buildAnswer([{ key: 0, name: 'Milk', issues: ['x'], suggestion: 'Milk', itemId: 'm1', quantity: '1', price: '1' }], '2026-11-23').items
    expect(Object.keys(sent).sort()).toEqual(['itemId', 'price', 'quantity'])
  })
})
