import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import '@testing-library/jest-dom'
import { Provider } from 'react-redux'
import { configureStore } from '@reduxjs/toolkit'
import { MemoryRouter, Routes, Route, useLocation } from 'react-router-dom'
import ItemDetailPage from './ItemDetailPage'
import itemReducer from '../features/items/itemSlice'
import itemService from '../features/items/itemService'

jest.mock('react-toastify', () => ({ toast: { success: jest.fn(), error: jest.fn() } }))
jest.mock('../features/items/itemService', () => ({
  __esModule: true,
  default: { getItem: jest.fn() },
}))
// The price chart is not what these tests are about, and it cannot be measured in jsdom.
jest.mock('recharts', () => {
  const Nothing = () => null
  return {
    BarChart: Nothing, Bar: Nothing, XAxis: Nothing, YAxis: Nothing,
    CartesianGrid: Nothing, Tooltip: Nothing, ResponsiveContainer: Nothing,
  }
})

const milk = {
  _id: 'm1', name: 'Milk', brand: 'Peak', price: 1000, unitPrice: 500, quantity: 2,
  frequency: 'weekly', totalSpent: 4000, comment: '', itemDisabled: false, boughtAt: [],
}

// One object for every call: the pages start their work again whenever the user object changes.
const signedIn = { user: { name: 'Ada', token: 'tok-1' } }

const Where = () => <div data-testid='where'>{useLocation().pathname}</div>

// `entries` are the pages already visited, the last one being the page that is open.
const renderDetails = async (entries) => {
  itemService.getItem.mockResolvedValue(milk)
  const store = configureStore({
    reducer: {
      auth: () => signedIn,
      items: itemReducer,
    },
  })
  render(
    <Provider store={store}>
      <MemoryRouter initialEntries={entries} initialIndex={entries.length - 1}>
        <Where />
        <Routes>
          <Route path='/items/:itemId' element={<ItemDetailPage />} />
          <Route path='/shopping' element={<div>Shopping page</div>} />
          <Route path='/dashboard' element={<div>Dashboard page</div>} />
          <Route path='/lists/:listId/items' element={<div>Items page</div>} />
        </Routes>
      </MemoryRouter>
    </Provider>
  )
  await screen.findByText('Milk')
  return userEvent.setup()
}

beforeEach(() => jest.clearAllMocks())

describe('Back on the item details page', () => {
  test('in a tab that opened on this page, Back goes to the shopping list', async () => {
    const user = await renderDetails(['/items/m1'])
    await user.click(screen.getByRole('button', { name: /Back/ }))
    expect(screen.getByText('Shopping page')).toBeInTheDocument()
    expect(screen.getByTestId('where')).toHaveTextContent('/shopping')
  })

  test('after coming from another page of the app, Back returns to that page', async () => {
    const user = await renderDetails(['/dashboard', '/items/m1'])
    await user.click(screen.getByRole('button', { name: /Back/ }))
    expect(screen.getByText('Dashboard page')).toBeInTheDocument()
    expect(screen.getByTestId('where')).toHaveTextContent('/dashboard')
  })

  test('after coming from an items page, Back returns there and not to the shopping list', async () => {
    const user = await renderDetails(['/shopping', '/lists/l1/items', '/items/m1'])
    await user.click(screen.getByRole('button', { name: /Back/ }))
    expect(screen.getByText('Items page')).toBeInTheDocument()
    expect(screen.queryByText('Shopping page')).not.toBeInTheDocument()
  })

  test('the details of the item are shown', async () => {
    await renderDetails(['/items/m1'])
    expect(itemService.getItem).toHaveBeenCalledWith('m1', 'tok-1')
    expect(screen.getByText('Peak')).toBeInTheDocument()
  })
})
