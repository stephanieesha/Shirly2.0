// The lines on the receipt review screen: what the person can change, what is still wrong with
// a line, and what is sent to the server when they approve. Plain functions, so they are easy to test.

const MAX_QUANTITY = 999
const MAX_PRICE = 100000

// An empty box counts as 0 and text that is not a number is NaN, so neither is an amount.
const isAmount = (text, max) => {
  const number = Number(text)
  return number > 0 && number <= max
}

const round2 = (number) => Math.round(number * 100) / 100

// One editable line for each line the server read. Quantity and price are kept as the text in
// the box, so a half-typed number is not thrown away. A "close" match is not trusted until the
// person has confirmed it or chosen another item.
export const toReviewLines = (receipt) =>
  (receipt.items || []).map((line, index) => ({
    key: index,
    name: line.name,
    issues: line.issues || [],
    itemId: line.match ? line.match.itemId : '',
    suggestion: line.match ? line.match.name : '',
    checked: !line.match || line.match.confidence !== 'close',
    quantity: String(line.quantity),
    price: String(line.price),
  }))

// What still has to be fixed on a line before it can be saved, or null when it is fine.
export const lineProblem = (line) => {
  if (!line.itemId) return 'Choose an item for this line, or remove it.'
  if (!line.checked) return 'Check that this is the right item.'
  if (!isAmount(line.quantity, MAX_QUANTITY)) return `Quantity must be more than 0 and no more than ${MAX_QUANTITY}.`
  if (!isAmount(line.price, MAX_PRICE)) return 'Enter the price for this line.'
  return null
}

// The lines add up to this, counting only prices that are numbers.
export const linesTotal = (lines) =>
  round2(lines.reduce((sum, line) => sum + (isAmount(line.price, MAX_PRICE) ? Number(line.price) : 0), 0))

// What the approve request carries: the date, and for each line kept, its item, quantity and price.
export const buildAnswer = (lines, date) => ({
  date,
  items: lines.map((line) => ({
    itemId: line.itemId,
    quantity: Number(line.quantity),
    price: Number(line.price),
  })),
})
