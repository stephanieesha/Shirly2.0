import axios from 'axios'
import receiptService, { errorMessage, UPLOAD_TIMEOUT_MS } from './receiptService'

jest.mock('axios', () => ({ __esModule: true, default: { post: jest.fn() } }))

beforeEach(() => jest.resetAllMocks())

describe('uploadReceipt', () => {
  it('posts the photo in the form field "receipt", with the login', async () => {
    axios.post.mockResolvedValue({ data: { receipt: { id: 'r1' } } })
    const file = new File(['x'], 'receipt.jpg', { type: 'image/jpeg' })
    const result = await receiptService.uploadReceipt(file, 'tok-1')

    expect(result).toEqual({ receipt: { id: 'r1' } })
    const [url, form, options] = axios.post.mock.calls[0]
    expect(url).toBe('/api/receipts/')
    expect(form).toBeInstanceOf(FormData)
    expect(form.get('receipt')).toBe(file)
    expect([...form.keys()]).toEqual(['receipt'])
    expect(options).toEqual({ headers: { Authorization: 'Bearer tok-1' }, timeout: UPLOAD_TIMEOUT_MS })
  })

  it('waits longer than the server may take, which is two tries of a minute each', () => {
    expect(UPLOAD_TIMEOUT_MS).toBe(150000)
    expect(UPLOAD_TIMEOUT_MS).toBeGreaterThan(2 * 60 * 1000 + 5000)
  })

  it('lets the error through, so the page can show its message', async () => {
    axios.post.mockRejectedValue(new Error('Request failed'))
    await expect(receiptService.uploadReceipt(new File(['x'], 'a.jpg'), 't')).rejects.toThrow('Request failed')
  })
})

describe('approveReceipt', () => {
  it('posts the confirmed lines to the receipt\'s approve address, with the login', async () => {
    axios.post.mockResolvedValue({ data: { total: 8.5 } })
    const answer = { date: '2026-11-23', items: [{ itemId: 'm1', quantity: 1, price: 2.5 }] }
    const result = await receiptService.approveReceipt('rec1', answer, 'tok-1')

    expect(result).toEqual({ total: 8.5 })
    expect(axios.post).toHaveBeenCalledWith('/api/receipts/rec1/approve', answer, { headers: { Authorization: 'Bearer tok-1' } })
  })
})

describe('errorMessage', () => {
  it('uses the message the server sent', () => {
    expect(errorMessage({ response: { data: { message: 'That photo is larger than 5 MB.' } }, message: 'Request failed with status code 413' }))
      .toBe('That photo is larger than 5 MB.')
  })

  it('uses the error\'s own message when the server sent none', () => {
    expect(errorMessage({ response: { data: {} }, message: 'Network Error' })).toBe('Network Error')
    expect(errorMessage({ message: 'Network Error' })).toBe('Network Error')
  })

  it('has a plain message when there is nothing else', () => {
    expect(errorMessage({})).toBe('Something went wrong. Try again.')
  })
})
