import { render, screen, waitFor, within, fireEvent } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import '@testing-library/jest-dom'
import { Provider } from 'react-redux'
import { configureStore } from '@reduxjs/toolkit'
import { MemoryRouter, Routes, Route } from 'react-router-dom'
import ReceiptPage from './ReceiptPage'
import receiptService from '../features/receipts/receiptService'
import itemService from '../features/items/itemService'

jest.mock('../features/receipts/receiptService', () => ({
  __esModule: true,
  default: { uploadReceipt: jest.fn(), approveReceipt: jest.fn() },
  errorMessage: (error) => (error.response && error.response.data && error.response.data.message) || error.message,
}))
jest.mock('../features/items/itemService', () => ({
  __esModule: true,
  default: { getItems: jest.fn() },
}))

const myItems = [
  { _id: 'm1', name: 'Milk', brand: 'Peak' },
  { _id: 'b1', name: 'Brown bread', brand: '' },
  { _id: 'e1', name: 'Eggs', brand: '' },
]

const uploaded = (receipt = {}) => ({
  receipt: {
    id: 'rec1',
    status: 'read',
    store: 'Corner Shop',
    date: '2026-11-23',
    total: 9.5,
    warnings: [],
    items: [
      { name: 'Milk 1L', quantity: 1, unitPrice: 2.5, price: 2.5, issues: [], match: { itemId: 'm1', listId: 'l1', name: 'Milk', confidence: 'exact' } },
      { name: 'Bread', quantity: 2, unitPrice: 3, price: 6, issues: [], match: { itemId: 'b1', listId: 'l1', name: 'Brown bread', confidence: 'close' } },
      { name: 'Mystery bar', quantity: 1, unitPrice: 1, price: 1, issues: [], match: null },
    ],
    ...receipt,
  },
  remainingToday: 7,
})

const approved = {
  receipt: { id: 'rec1', status: 'approved', date: '2026-11-23' },
  saved: [
    { itemId: 'm1', name: 'Milk', quantity: 1, price: 2.5 },
    { itemId: 'b1', name: 'Brown bread', quantity: 2, price: 6 },
  ],
  total: 8.5,
}

const photo = () => new File(['not really a photo'], 'receipt.jpg', { type: 'image/jpeg' })

const renderPage = () => {
  const store = configureStore({ reducer: { auth: () => ({ user: { name: 'Ada', token: 'tok-1' } }) } })
  return render(
    <Provider store={store}>
      <MemoryRouter initialEntries={['/receipts']}>
        <Routes>
          <Route path='/receipts' element={<ReceiptPage />} />
          <Route path='/dashboard' element={<div>Dashboard page</div>} />
          <Route path='/login' element={<div>Login page</div>} />
        </Routes>
      </MemoryRouter>
    </Provider>
  )
}

// Opens the page, sends a photo, and waits for the review screen.
const openReview = async (response = uploaded()) => {
  receiptService.uploadReceipt.mockResolvedValue(response)
  const user = userEvent.setup()
  renderPage()
  await user.upload(screen.getByLabelText('Receipt photo'), photo())
  await screen.findByRole('button', { name: /Approve and save/ })
  return user
}

const approveButton = () => screen.getByRole('button', { name: /Approve and save|Saving/ })
const itemBox = (name) => screen.getByLabelText(`Item for ${name}`)
const quantityBox = (name) => screen.getByLabelText(`Quantity for ${name}`)
const priceBox = (name) => screen.getByLabelText(`Price (₦) for ${name}`)

// Settles the two lines that need attention in the standard receipt.
const fixTheOthers = async (user) => {
  await user.click(screen.getByRole('button', { name: 'Confirm Brown bread for Bread' }))
  await user.selectOptions(itemBox('Mystery bar'), 'e1')
}

beforeEach(() => {
  jest.resetAllMocks()
  itemService.getItems.mockResolvedValue(myItems)
})

describe('choosing a photo', () => {
  it('starts by asking for a photo', async () => {
    renderPage()
    expect(screen.getByRole('button', { name: 'Choose a photo' })).toBeInTheDocument()
    await waitFor(() => expect(itemService.getItems).toHaveBeenCalledWith({ includeDisabled: false }, 'tok-1'))
  })

  it('sends the photo with the person\'s login and shows that it is being read', async () => {
    let finish
    receiptService.uploadReceipt.mockReturnValue(new Promise((resolve) => { finish = resolve }))
    const user = userEvent.setup()
    renderPage()
    const file = photo()
    await user.upload(screen.getByLabelText('Receipt photo'), file)

    expect(receiptService.uploadReceipt).toHaveBeenCalledWith(file, 'tok-1')
    expect(screen.getByText('Reading your receipt…')).toBeInTheDocument()
    expect(screen.getByText('This can take a minute or two. Keep this page open.')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Choose a photo' })).not.toBeInTheDocument()

    finish(uploaded())
    expect(await screen.findByRole('button', { name: /Approve and save/ })).toBeInTheDocument()
  })

  it('ignores a choice that has no file in it', async () => {
    renderPage()
    fireEvent.change(screen.getByLabelText('Receipt photo'), { target: { files: [] } })

    expect(receiptService.uploadReceipt).not.toHaveBeenCalled()
    expect(screen.getByRole('button', { name: 'Choose a photo' })).toBeInTheDocument()
  })

  it('says so when the person\'s items cannot be loaded', async () => {
    itemService.getItems.mockRejectedValue(new Error('Network Error'))
    renderPage()

    expect(await screen.findByRole('alert')).toHaveTextContent('Your items could not be loaded. Reload the page and try again.')
  })

  it('goes back to the login page when nobody is logged in', async () => {
    const store = configureStore({ reducer: { auth: () => ({ user: null }) } })
    render(
      <Provider store={store}>
        <MemoryRouter initialEntries={['/receipts']}>
          <Routes>
            <Route path='/receipts' element={<ReceiptPage />} />
            <Route path='/login' element={<div>Login page</div>} />
          </Routes>
        </MemoryRouter>
      </Provider>
    )
    expect(await screen.findByText('Login page')).toBeInTheDocument()
    expect(itemService.getItems).not.toHaveBeenCalled()
  })
})

describe('when a photo cannot be read', () => {
  // What axios throws when the server answers with an error. A body that is a page, not a
  // message, is what a proxy sends when it gives up on the server.
  const refused = (status, message) => ({
    isAxiosError: true,
    message: `Request failed with status code ${status}`,
    response: { status, data: message === undefined ? '<html>Bad Gateway</html>' : { message } },
  })
  const noAnswer = (code, message = 'Network Error') => ({ isAxiosError: true, code, message })

  // Opens the page and sends a photo that fails with this error.
  const failWith = async (error) => {
    receiptService.uploadReceipt.mockRejectedValue(error)
    const user = userEvent.setup()
    renderPage()
    const file = photo()
    await user.upload(screen.getByLabelText('Receipt photo'), file)
    await screen.findByRole('alert')
    return { user, file }
  }

  const unreadable = "This doesn't look like a receipt. Upload a photo of a shopping receipt."

  it('says what happened, how to take a better photo, and that the upload was not used up', async () => {
    await failWith(refused(422, unreadable))
    const panel = screen.getByRole('alert')

    expect(within(panel).getByText("We couldn't read that receipt")).toBeInTheDocument()
    expect(within(panel).getByText(unreadable)).toBeInTheDocument()
    expect(within(panel).getByText('For a better photo')).toBeInTheDocument()
    expect(within(panel).getAllByRole('listitem').map((item) => item.textContent)).toEqual([
      'Lay the receipt flat on a plain surface.',
      'Use good light and avoid glare and shadows.',
      'Fit the whole receipt in the photo, from top to bottom.',
    ])
    expect(within(panel).getByText("This photo did not use up one of today's uploads.")).toBeInTheDocument()
  })

  it('moves the focus to the problem, so a keyboard or screen reader user finds it', async () => {
    await failWith(refused(422, unreadable))
    expect(screen.getByRole('alert')).toHaveFocus()
  })

  it('offers another photo in place of the usual first screen, and not the same photo again', async () => {
    await failWith(refused(422, unreadable))

    expect(screen.getByRole('button', { name: 'Choose another photo' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Try again' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Choose a photo' })).not.toBeInTheDocument()
    expect(screen.queryByText('Choose a photo of your receipt')).not.toBeInTheDocument()
  })

  it('opens the photo picker from Choose another photo', async () => {
    const { user } = await failWith(refused(422, unreadable))
    const open = jest.spyOn(HTMLInputElement.prototype, 'click').mockImplementation(() => {})
    try {
      await user.click(screen.getByRole('button', { name: 'Choose another photo' }))
      expect(open).toHaveBeenCalledTimes(1)
      expect(open.mock.instances[0]).toBe(screen.getByLabelText('Receipt photo'))
    } finally {
      open.mockRestore()
    }
  })

  it('reads the other photo when one is chosen, and the problem goes away', async () => {
    const { user } = await failWith(refused(422, unreadable))
    receiptService.uploadReceipt.mockResolvedValue(uploaded())
    const another = new File(['a better photo'], 'second.jpg', { type: 'image/jpeg' })
    await user.upload(screen.getByLabelText('Receipt photo'), another)

    expect(receiptService.uploadReceipt).toHaveBeenLastCalledWith(another, 'tok-1')
    expect(await screen.findByRole('button', { name: /Approve and save/ })).toBeInTheDocument()
    expect(screen.queryByText("We couldn't read that receipt")).not.toBeInTheDocument()
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })

  it('lets the person choose the very same photo again, as a browser ignores a choice that has not changed', async () => {
    // The photo picker is only on the page while the page asks for a photo, so each time it
    // comes back it is a new one that has nothing chosen in it.
    const { user, file } = await failWith(refused(422, unreadable))
    receiptService.uploadReceipt.mockResolvedValue(uploaded())
    await user.upload(screen.getByLabelText('Receipt photo'), file)

    expect(receiptService.uploadReceipt).toHaveBeenCalledTimes(2)
    expect(receiptService.uploadReceipt.mock.calls[1][0]).toBe(file)
    expect(await screen.findByRole('button', { name: /Approve and save/ })).toBeInTheDocument()
  })

  it('takes the problem away while the next photo is being read', async () => {
    const { user } = await failWith(refused(422, unreadable))
    receiptService.uploadReceipt.mockReturnValue(new Promise(() => {}))
    await user.upload(screen.getByLabelText('Receipt photo'), photo())

    expect(screen.getByText('Reading your receipt…')).toBeInTheDocument()
    expect(screen.queryByText("We couldn't read that receipt")).not.toBeInTheDocument()
  })

  it('does not bring an old problem back after a good read and a fresh start', async () => {
    const { user } = await failWith(refused(422, unreadable))
    receiptService.uploadReceipt.mockResolvedValue(uploaded())
    await user.upload(screen.getByLabelText('Receipt photo'), photo())
    await user.click(await screen.findByRole('button', { name: 'Discard and start over' }))

    expect(screen.getByRole('button', { name: 'Choose a photo' })).toBeInTheDocument()
    expect(screen.queryByText("We couldn't read that receipt")).not.toBeInTheDocument()
  })

  it('too large: shows the limit the server gave and offers another photo', async () => {
    await failWith(refused(413, 'That photo is larger than 5 MB. Crop it or take it again at a lower quality.'))
    const panel = screen.getByRole('alert')

    expect(within(panel).getByText('That photo is too big')).toBeInTheDocument()
    expect(within(panel).getByText('That photo is larger than 5 MB. Crop it or take it again at a lower quality.')).toBeInTheDocument()
    expect(within(panel).getByRole('button', { name: 'Choose another photo' })).toBeInTheDocument()
    expect(within(panel).queryByText('For a better photo')).not.toBeInTheDocument()
    expect(within(panel).queryByText(/did not use up/)).not.toBeInTheDocument()
  })

  it('the wrong kind of file: says which kinds work and offers another photo', async () => {
    await failWith(refused(415, 'Upload a JPEG, PNG or WebP photo of the receipt.'))
    const panel = screen.getByRole('alert')

    expect(within(panel).getByText("That kind of file can't be read")).toBeInTheDocument()
    expect(within(panel).getByText('Upload a JPEG, PNG or WebP photo of the receipt.')).toBeInTheDocument()
    expect(within(panel).getByRole('button', { name: 'Choose another photo' })).toBeInTheDocument()
  })

  describe('when trying again could work', () => {
    it('reading is busy: sends the very same photo again', async () => {
      const { user, file } = await failWith(refused(503, 'Receipt reading is busy right now. Try again in a minute.'))
      const panel = screen.getByRole('alert')
      expect(within(panel).getByText("Receipt reading isn't working right now")).toBeInTheDocument()
      expect(within(panel).getByText('Receipt reading is busy right now. Try again in a minute.')).toBeInTheDocument()

      receiptService.uploadReceipt.mockResolvedValue(uploaded())
      await user.click(screen.getByRole('button', { name: 'Try again' }))

      expect(receiptService.uploadReceipt).toHaveBeenCalledTimes(2)
      expect(receiptService.uploadReceipt.mock.calls[1][0]).toBe(file)
      expect(receiptService.uploadReceipt.mock.calls[1][1]).toBe('tok-1')
      expect(await screen.findByRole('button', { name: /Approve and save/ })).toBeInTheDocument()
      expect(screen.queryByRole('alert')).not.toBeInTheDocument()
    })

    it('still offers another photo, as the second choice', async () => {
      await failWith(refused(503, 'Receipt reading is busy right now. Try again in a minute.'))
      expect(screen.getByRole('button', { name: 'Choose another photo' })).toBeInTheDocument()
      expect(screen.getByRole('button', { name: 'Try again' })).toBeInTheDocument()
    })

    it('shows that it is reading again while it tries, then the problem again if it fails again', async () => {
      const { user } = await failWith(refused(503, 'Receipt reading is busy right now. Try again in a minute.'))
      let fail
      receiptService.uploadReceipt.mockReturnValue(new Promise((resolve, reject) => { fail = reject }))
      await user.click(screen.getByRole('button', { name: 'Try again' }))

      expect(screen.getByText('Reading your receipt…')).toBeInTheDocument()
      expect(screen.queryByRole('alert')).not.toBeInTheDocument()

      fail(refused(504, 'Reading the receipt took too long. Try again.'))
      const panel = await screen.findByRole('alert')
      expect(within(panel).getByText('Reading the receipt took too long. Try again.')).toBeInTheDocument()
      expect(panel).toHaveFocus()
      expect(receiptService.uploadReceipt).toHaveBeenCalledTimes(2)
    })

    it.each([502, 503, 504])('%i from a proxy, with a page and no message: plain words, not axios\'s', async (status) => {
      await failWith(refused(status))
      const panel = screen.getByRole('alert')

      expect(within(panel).getByText('Reading is busy or unavailable. Try again in a minute.')).toBeInTheDocument()
      expect(panel).not.toHaveTextContent('status code')
      expect(within(panel).getByRole('button', { name: 'Try again' })).toBeInTheDocument()
    })

    it('the server cannot be reached: says to check the connection, and sends the same photo again', async () => {
      const { user, file } = await failWith(noAnswer('ERR_NETWORK'))
      const panel = screen.getByRole('alert')
      expect(within(panel).getByText("Couldn't reach Shirly")).toBeInTheDocument()
      expect(within(panel).getByText('Check your internet connection, then try again.')).toBeInTheDocument()
      expect(panel).not.toHaveTextContent('Network Error')

      receiptService.uploadReceipt.mockResolvedValue(uploaded())
      await user.click(screen.getByRole('button', { name: 'Try again' }))
      expect(receiptService.uploadReceipt.mock.calls[1][0]).toBe(file)
      expect(await screen.findByRole('button', { name: /Approve and save/ })).toBeInTheDocument()
    })

    it('no answer in time: says it took too long', async () => {
      await failWith(noAnswer('ECONNABORTED', 'timeout of 150000ms exceeded'))
      const panel = screen.getByRole('alert')

      expect(within(panel).getByText('That took too long')).toBeInTheDocument()
      expect(within(panel).getByText('Reading the receipt took too long. Try again, or use a smaller photo.')).toBeInTheDocument()
      expect(panel).not.toHaveTextContent('timeout of')
      expect(within(panel).getByRole('button', { name: 'Try again' })).toBeInTheDocument()
    })
  })

  describe('when nothing the person sends will be accepted yet', () => {
    it('no uploads left: says when to come back, and offers only the way back', async () => {
      const said = 'You have used all 10 receipt uploads for today. You can upload again in about 5 hours.'
      const { user } = await failWith(refused(429, said))
      const panel = screen.getByRole('alert')

      expect(within(panel).getByText('No uploads left for today')).toBeInTheDocument()
      expect(within(panel).getByText(said)).toBeInTheDocument()
      expect(screen.queryByRole('button', { name: 'Choose another photo' })).not.toBeInTheDocument()
      expect(screen.queryByRole('button', { name: 'Choose a photo' })).not.toBeInTheDocument()
      expect(screen.queryByRole('button', { name: 'Try again' })).not.toBeInTheDocument()

      await user.click(screen.getByRole('button', { name: 'Back to dashboard' }))
      expect(await screen.findByText('Dashboard page')).toBeInTheDocument()
    })

    it('the login has run out: says to log in again, and offers only the way back', async () => {
      await failWith(refused(401, 'Not authorized'))
      const panel = screen.getByRole('alert')

      expect(within(panel).getByText('You need to log in again')).toBeInTheDocument()
      expect(within(panel).getByText('Your login has expired. Log out, log in again, then upload the photo.')).toBeInTheDocument()
      expect(panel).not.toHaveTextContent('Not authorized')
      expect(screen.queryByRole('button', { name: 'Choose another photo' })).not.toBeInTheDocument()
      expect(screen.getByRole('button', { name: 'Back to dashboard' })).toBeInTheDocument()
    })
  })

  it('still shows other errors in the plain box, so the problem panel is only for photos', async () => {
    itemService.getItems.mockRejectedValue(new Error('Network Error'))
    renderPage()

    const box = await screen.findByRole('alert')
    expect(box).toHaveTextContent('Your items could not be loaded. Reload the page and try again.')
    expect(box).not.toHaveFocus()
    expect(screen.getByRole('button', { name: 'Choose a photo' })).toBeInTheDocument()
  })
})

describe('the review screen', () => {
  it('shows the store, the date and every line that was read', async () => {
    await openReview()

    expect(screen.getByText('Corner Shop')).toBeInTheDocument()
    expect(screen.getByLabelText('Date of purchase')).toHaveValue('2026-11-23')
    expect(screen.getByText(/3 lines · 7 reads left today/)).toBeInTheDocument()
    expect(screen.getByText('Milk 1L')).toBeInTheDocument()
    expect(screen.getByText('Bread')).toBeInTheDocument()
    expect(screen.getByText('Mystery bar')).toBeInTheDocument()
  })

  it('starts each line on the item it was matched to, with the person\'s items to choose from', async () => {
    await openReview()
    await waitFor(() => expect(within(itemBox('Milk 1L')).getAllByRole('option')).toHaveLength(4))

    expect(itemBox('Milk 1L')).toHaveValue('m1')
    expect(itemBox('Bread')).toHaveValue('b1')
    expect(itemBox('Mystery bar')).toHaveValue('')
    const labels = within(itemBox('Milk 1L')).getAllByRole('option').map((option) => option.textContent)
    expect(labels).toEqual(['Choose an item…', 'Brown bread', 'Eggs', 'Milk (Peak)'])
  })

  it('uses today when the receipt has no date, and does not allow a date after today', async () => {
    await openReview(uploaded({ date: null }))
    const today = new Date().toLocaleDateString('en-CA')

    expect(screen.getByLabelText('Date of purchase')).toHaveValue(today)
    expect(screen.getByLabelText('Date of purchase')).toHaveAttribute('max', today)
  })

  it('still shows the matched item while the list of items is loading', async () => {
    itemService.getItems.mockReturnValue(new Promise(() => {}))
    receiptService.uploadReceipt.mockResolvedValue(uploaded())
    const user = userEvent.setup()
    renderPage()
    await user.upload(screen.getByLabelText('Receipt photo'), photo())
    await screen.findByRole('button', { name: /Approve and save/ })

    expect(itemBox('Milk 1L')).toHaveValue('m1')
    expect(within(itemBox('Milk 1L')).getByRole('option', { name: 'Milk' })).toBeInTheDocument()
  })

  it('shows the quantity and the line price as read', async () => {
    await openReview()

    expect(quantityBox('Bread')).toHaveValue(2)
    expect(priceBox('Bread')).toHaveValue(6)
  })

  it('cannot be approved until a close match is checked and an unmatched line has an item', async () => {
    const user = await openReview()

    expect(approveButton()).toBeDisabled()
    expect(screen.getByText('2 lines need attention before this can be saved.')).toBeInTheDocument()
    expect(screen.getByText(/Looks like/)).toHaveTextContent('Looks like Brown bread. Is that the right item?')
    expect(screen.getByText('Choose an item for this line, or remove it.')).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Confirm Brown bread for Bread' }))
    expect(screen.queryByText(/Looks like/)).not.toBeInTheDocument()
    expect(screen.getByText('1 line needs attention before this can be saved.')).toBeInTheDocument()
    expect(approveButton()).toBeDisabled()

    await user.selectOptions(itemBox('Mystery bar'), 'e1')
    expect(approveButton()).toBeEnabled()
    expect(screen.queryByText(/need.* attention/)).not.toBeInTheDocument()
  })

  it('counts choosing another item for a close match as checking it', async () => {
    const user = await openReview()
    await waitFor(() => expect(within(itemBox('Bread')).getAllByRole('option')).toHaveLength(4))
    await user.selectOptions(itemBox('Bread'), 'e1')

    expect(screen.queryByText(/Looks like/)).not.toBeInTheDocument()
    expect(itemBox('Bread')).toHaveValue('e1')
  })

  it('removes a line when asked', async () => {
    const user = await openReview()
    await user.click(screen.getByRole('button', { name: 'Remove Mystery bar' }))

    expect(screen.queryByText('Mystery bar')).not.toBeInTheDocument()
    expect(screen.getByText(/2 lines · 7 reads left today/)).toBeInTheDocument()
    expect(screen.getByText('Milk 1L')).toBeInTheDocument()
  })

  it('refuses a quantity or price that is not usable and says what is wrong', async () => {
    const user = await openReview()
    await fixTheOthers(user)
    expect(approveButton()).toBeEnabled()

    await user.clear(quantityBox('Milk 1L'))
    expect(approveButton()).toBeDisabled()
    expect(screen.getByText('Quantity must be more than 0 and no more than 999.')).toBeInTheDocument()

    await user.type(quantityBox('Milk 1L'), '1')
    await user.clear(priceBox('Milk 1L'))
    expect(approveButton()).toBeDisabled()
    expect(screen.getByText('Enter the price for this line.')).toBeInTheDocument()

    await user.type(priceBox('Milk 1L'), '2.5')
    expect(approveButton()).toBeEnabled()
  })

  it('works out the total of the lines again as they are edited', async () => {
    const user = await openReview(uploaded({ total: 9.5 }))
    expect(screen.getByText(/Lines add up to/)).toHaveTextContent('Lines add up to ₦9.50')
    expect(screen.getByText(/Matches the receipt total of ₦9.50/)).toBeInTheDocument()

    await user.clear(priceBox('Mystery bar'))
    await user.type(priceBox('Mystery bar'), '4')
    expect(screen.getByText(/Lines add up to/)).toHaveTextContent('Lines add up to ₦12.50')
    expect(screen.getByText('The receipt total is ₦9.50')).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Remove Mystery bar' }))
    expect(screen.getByText(/Lines add up to/)).toHaveTextContent('Lines add up to ₦8.50')
  })

  it('shows what the reader noted, but not its note about the total, which may be out of date', async () => {
    await openReview(uploaded({
      warnings: [
        '1 line was left out (no name, or a discount or negative amount).',
        'The items add up to 8.50 but the receipt total is 9.50. Tax, discounts or lines that could not be read can explain the difference.',
      ],
    }))

    expect(screen.getByText(/1 line was left out/)).toBeInTheDocument()
    expect(screen.queryByText(/The items add up to/)).not.toBeInTheDocument()
  })

  it('shows the note made on a line, and drops it once the person edits the quantity', async () => {
    const response = uploaded()
    response.receipt.items[0].issues = ['Quantity was unclear, so it was set to 1.']
    const user = await openReview(response)
    expect(screen.getByText('Quantity was unclear, so it was set to 1.')).toBeInTheDocument()

    await user.clear(quantityBox('Milk 1L'))
    await user.type(quantityBox('Milk 1L'), '3')
    expect(screen.queryByText('Quantity was unclear, so it was set to 1.')).not.toBeInTheDocument()
  })

  it('drops the note made on a line once the person edits the price', async () => {
    const response = uploaded()
    response.receipt.items[0].issues = ['Price could not be read.']
    const user = await openReview(response)
    expect(screen.getByText('Price could not be read.')).toBeInTheDocument()

    await user.clear(priceBox('Milk 1L'))
    await user.type(priceBox('Milk 1L'), '2.5')
    expect(screen.queryByText('Price could not be read.')).not.toBeInTheDocument()
  })

  it('needs a date', async () => {
    const user = await openReview()
    await fixTheOthers(user)
    await user.clear(screen.getByLabelText('Date of purchase'))

    expect(approveButton()).toBeDisabled()
  })

  it('can be thrown away to start again', async () => {
    const user = await openReview()
    await user.click(screen.getByRole('button', { name: 'Discard and start over' }))

    expect(screen.getByRole('button', { name: 'Choose a photo' })).toBeInTheDocument()
    expect(screen.queryByText('Milk 1L')).not.toBeInTheDocument()
    expect(receiptService.approveReceipt).not.toHaveBeenCalled()
  })

  it('clears an old error when the person starts over', async () => {
    receiptService.approveReceipt.mockRejectedValue({ response: { data: { message: 'Could not save this receipt to your history. Try again.' } } })
    const user = await openReview()
    await fixTheOthers(user)
    await user.click(approveButton())
    await screen.findByRole('alert')
    await user.click(screen.getByRole('button', { name: 'Discard and start over' }))

    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Choose a photo' })).toBeInTheDocument()
  })

  it('has nothing to save once every line has been removed', async () => {
    const user = await openReview()
    for (const name of ['Milk 1L', 'Bread', 'Mystery bar']) {
      await user.click(screen.getByRole('button', { name: `Remove ${name}` }))
    }

    expect(screen.getByText('You removed every line')).toBeInTheDocument()
    expect(approveButton()).toBeDisabled()
    expect(screen.queryByText(/need.* attention/)).not.toBeInTheDocument()
  })
})

describe('approving', () => {
  it('sends the edited lines and the date, and shows what was saved', async () => {
    receiptService.approveReceipt.mockResolvedValue(approved)
    const user = await openReview()
    await fixTheOthers(user)
    await user.clear(quantityBox('Milk 1L'))
    await user.type(quantityBox('Milk 1L'), '2')
    await user.clear(priceBox('Milk 1L'))
    await user.type(priceBox('Milk 1L'), '5.2')
    await user.clear(screen.getByLabelText('Date of purchase'))
    await user.type(screen.getByLabelText('Date of purchase'), '2026-11-20')
    await user.click(approveButton())

    expect(receiptService.approveReceipt).toHaveBeenCalledTimes(1)
    expect(receiptService.approveReceipt).toHaveBeenCalledWith(
      'rec1',
      {
        date: '2026-11-20',
        items: [
          { itemId: 'm1', quantity: 2, price: 5.2 },
          { itemId: 'b1', quantity: 2, price: 6 },
          { itemId: 'e1', quantity: 1, price: 1 },
        ],
      },
      'tok-1'
    )
    expect(await screen.findByText('Saved to your history')).toBeInTheDocument()
    expect(screen.getByText(/2 items · ₦8.50 · 23 Nov 2026/)).toBeInTheDocument()
    expect(screen.getByText('Brown bread × 2')).toBeInTheDocument()
  })

  it('leaves out a line that was removed', async () => {
    receiptService.approveReceipt.mockResolvedValue(approved)
    const user = await openReview()
    await user.click(screen.getByRole('button', { name: 'Remove Mystery bar' }))
    await user.click(screen.getByRole('button', { name: 'Confirm Brown bread for Bread' }))
    await user.click(approveButton())

    const [, answer] = receiptService.approveReceipt.mock.calls[0]
    expect(answer.items.map((line) => line.itemId)).toEqual(['m1', 'b1'])
  })

  it('sends the chosen item when the person picks another one', async () => {
    receiptService.approveReceipt.mockResolvedValue(approved)
    const user = await openReview()
    await waitFor(() => expect(within(itemBox('Bread')).getAllByRole('option')).toHaveLength(4))
    await user.selectOptions(itemBox('Bread'), 'e1')
    await user.selectOptions(itemBox('Mystery bar'), 'm1')
    await user.click(approveButton())

    const [, answer] = receiptService.approveReceipt.mock.calls[0]
    expect(answer.items.map((line) => line.itemId)).toEqual(['m1', 'e1', 'm1'])
  })

  it('cannot be sent twice while it is saving', async () => {
    let finish
    receiptService.approveReceipt.mockReturnValue(new Promise((resolve) => { finish = resolve }))
    const user = await openReview()
    await fixTheOthers(user)
    await user.click(approveButton())

    expect(approveButton()).toBeDisabled()
    expect(approveButton()).toHaveTextContent('Saving…')
    await user.click(approveButton())
    expect(screen.getByRole('button', { name: 'Discard and start over' })).toBeDisabled()
    expect(screen.getByRole('button', { name: 'Remove Milk 1L' })).toBeDisabled()
    expect(priceBox('Milk 1L')).toBeDisabled()
    expect(quantityBox('Milk 1L')).toBeDisabled()
    expect(itemBox('Milk 1L')).toBeDisabled()
    expect(screen.getByLabelText('Date of purchase')).toBeDisabled()
    expect(receiptService.approveReceipt).toHaveBeenCalledTimes(1)

    finish(approved)
    expect(await screen.findByText('Saved to your history')).toBeInTheDocument()
  })

  it('shows the server\'s message and keeps every edit when saving fails', async () => {
    receiptService.approveReceipt.mockRejectedValue({ response: { data: { message: 'Could not save this receipt to your history. Try again.' } } })
    const user = await openReview()
    await fixTheOthers(user)
    await user.clear(priceBox('Milk 1L'))
    await user.type(priceBox('Milk 1L'), '2.75')
    await user.click(approveButton())

    expect(await screen.findByRole('alert')).toHaveTextContent('Could not save this receipt to your history. Try again.')
    expect(priceBox('Milk 1L')).toHaveValue(2.75)
    expect(itemBox('Mystery bar')).toHaveValue('e1')
    expect(approveButton()).toBeEnabled()

    receiptService.approveReceipt.mockResolvedValue(approved)
    await user.click(approveButton())
    expect(await screen.findByText('Saved to your history')).toBeInTheDocument()
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })

  it('offers to scan another receipt, or to go back to the dashboard, once it is saved', async () => {
    receiptService.approveReceipt.mockResolvedValue(approved)
    const user = await openReview()
    await fixTheOthers(user)
    await user.click(approveButton())
    await screen.findByText('Saved to your history')

    await user.click(screen.getByRole('button', { name: 'Scan another receipt' }))
    expect(screen.getByRole('button', { name: 'Choose a photo' })).toBeInTheDocument()
    expect(screen.queryByText('Saved to your history')).not.toBeInTheDocument()
  })

  it('goes back to the dashboard from the saved screen', async () => {
    receiptService.approveReceipt.mockResolvedValue(approved)
    const user = await openReview()
    await fixTheOthers(user)
    await user.click(approveButton())
    await screen.findByText('Saved to your history')

    await user.click(screen.getByRole('button', { name: 'Back to dashboard' }))
    expect(await screen.findByText('Dashboard page')).toBeInTheDocument()
  })
})
