import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import '@testing-library/jest-dom'
import { Provider } from 'react-redux'
import { configureStore } from '@reduxjs/toolkit'
import { MemoryRouter, Routes, Route, useLocation } from 'react-router-dom'
import ShoppingListPage from './ShoppingListPage'
import itemReducer from '../features/items/itemSlice'
import listNameReducer from '../features/listName/listNameSlice'
import itemService from '../features/items/itemService'
import listNameService from '../features/listName/listNameService'

jest.mock('react-toastify', () => ({ toast: { success: jest.fn(), error: jest.fn() } }))
jest.mock('../features/items/itemService', () => ({
  __esModule: true,
  default: { generateShoppingList: jest.fn(), getItems: jest.fn() },
}))
jest.mock('../features/listName/listNameService', () => ({
  __esModule: true,
  default: { getListNames: jest.fn() },
}))

const due = [
  { _id: 'm1', name: 'Milk', brand: 'Peak', unitPrice: 500, quantity: 2, price: 1000, frequency: 'weekly', comment: '' },
  { _id: 'b1', name: 'Brown bread', brand: '', unitPrice: 800, quantity: 1, price: 800, frequency: 'weekly', comment: '' },
  { _id: 'e1', name: 'Eggs', brand: '', unitPrice: 300, quantity: 1, price: 300, frequency: 'weekly', comment: '' },
]

// One object for every call: the pages start their work again whenever the user object changes.
const signedIn = { user: { name: 'Ada', token: 'tok-1' } }

const Where = () => <div data-testid='where'>{useLocation().pathname}</div>

const renderPage = async () => {
  itemService.generateShoppingList.mockResolvedValue(due)
  itemService.getItems.mockResolvedValue(due)
  listNameService.getListNames.mockResolvedValue([])
  const store = configureStore({
    reducer: {
      auth: () => signedIn,
      items: itemReducer,
      listNames: listNameReducer,
    },
  })
  render(
    <Provider store={store}>
      <MemoryRouter initialEntries={['/shopping']}>
        <Where />
        <Routes>
          <Route path='/shopping' element={<ShoppingListPage />} />
          <Route path='/items/:itemId' element={<div>Item details page</div>} />
          <Route path='/dashboard' element={<div>Dashboard page</div>} />
        </Routes>
      </MemoryRouter>
    </Provider>
  )
  await screen.findByRole('link', { name: 'Milk' })
  return userEvent.setup()
}

// The row of the table that holds this item's name.
const rowOf = (name) => screen.getByRole('link', { name }).closest('div[style*="padding"]')

beforeEach(() => jest.clearAllMocks())

describe('item names on the shopping list', () => {
  test('every item to buy links to its details page', async () => {
    await renderPage()
    expect(screen.getByRole('link', { name: 'Milk' })).toHaveAttribute('href', '/items/m1')
    expect(screen.getByRole('link', { name: 'Brown bread' })).toHaveAttribute('href', '/items/b1')
    expect(screen.getByRole('link', { name: 'Eggs' })).toHaveAttribute('href', '/items/e1')
    expect(screen.getAllByRole('link')).toHaveLength(3)
  })

  test('the details open in a new tab that cannot reach back into this page', async () => {
    await renderPage()
    const link = screen.getByRole('link', { name: 'Milk' })
    expect(link).toHaveAttribute('target', '_blank')
    expect(link.getAttribute('rel')).toMatch(/\bnoopener\b/)
    expect(link.getAttribute('rel')).toMatch(/\bnoreferrer\b/)
    expect(link).toHaveAttribute('title', 'Open details in a new tab')
  })

  test('clicking a name leaves the click to the browser, so this tab stays as it is', async () => {
    const user = await renderPage()
    let leftToBrowser
    const watch = (event) => {
      // The router has had its turn by now. It calls preventDefault only when it takes over
      // the click to change page inside this tab.
      leftToBrowser = !event.defaultPrevented
      // jsdom cannot open tabs, so stop it from trying.
      event.preventDefault()
    }
    document.addEventListener('click', watch)
    try {
      await user.click(screen.getByRole('link', { name: 'Milk' }))
    } finally {
      document.removeEventListener('click', watch)
    }
    expect(leftToBrowser).toBe(true)
    expect(screen.getByTestId('where')).toHaveTextContent('/shopping')
    expect(screen.queryByText('Item details page')).not.toBeInTheDocument()
  })

  test('opening a name does not change the prices typed or the items already ticked', async () => {
    const user = await renderPage()
    const price = within(rowOf('Milk')).getAllByRole('spinbutton')[0]
    await user.clear(price)
    await user.type(price, '650')
    await user.click(within(rowOf('Brown bread')).getByRole('button', { name: /Bought/ }))
    await user.click(within(rowOf('Eggs')).getByRole('button', { name: /Skip/ }))

    const watch = (event) => event.preventDefault()
    document.addEventListener('click', watch)
    try {
      await user.click(screen.getByRole('link', { name: 'Milk' }))
    } finally {
      document.removeEventListener('click', watch)
    }

    expect(within(rowOf('Milk')).getAllByRole('spinbutton')[0]).toHaveValue(650)
    expect(within(rowOf('Brown bread')).getByText('✓ Bought')).toBeInTheDocument()
    expect(within(rowOf('Eggs')).getByText('✗ Skipped')).toBeInTheDocument()
  })

  test('items that were bought or skipped stay links in the Completed table', async () => {
    const user = await renderPage()
    await user.click(within(rowOf('Brown bread')).getByRole('button', { name: /Bought/ }))
    await user.click(within(rowOf('Eggs')).getByRole('button', { name: /Skip/ }))

    // One link per name: the name moved to the other table instead of being drawn twice.
    expect(screen.getByRole('link', { name: 'Brown bread' })).toHaveAttribute('href', '/items/b1')
    expect(screen.getByRole('link', { name: 'Brown bread' })).toHaveAttribute('target', '_blank')
    expect(screen.getByRole('link', { name: 'Eggs' })).toHaveAttribute('href', '/items/e1')
    expect(screen.getByRole('link', { name: 'Eggs' })).toHaveAttribute('target', '_blank')
    expect(within(rowOf('Brown bread')).getByText('✓ Bought')).toBeInTheDocument()
    expect(within(rowOf('Eggs')).getByText('✗ Skipped')).toBeInTheDocument()
  })

  test('a skipped item keeps its strike-through', async () => {
    const user = await renderPage()
    await user.click(within(rowOf('Eggs')).getByRole('button', { name: /Skip/ }))
    const name = screen.getByRole('link', { name: 'Eggs' }).parentElement
    expect(name).toHaveStyle({ textDecoration: 'line-through' })
    expect(screen.getByRole('link', { name: 'Eggs' })).toHaveStyle({ textDecoration: 'none' })
  })

  test('undo puts the item back in the list to buy, still as a link', async () => {
    const user = await renderPage()
    await user.click(within(rowOf('Eggs')).getByRole('button', { name: /Skip/ }))
    await user.click(within(rowOf('Eggs')).getByTitle('Undo'))
    expect(within(rowOf('Eggs')).getByRole('button', { name: /Bought/ })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Eggs' })).toHaveAttribute('href', '/items/e1')
  })

  test('the names still sort A to Z', async () => {
    const user = await renderPage()
    await user.click(screen.getByRole('button', { name: /^Name/ }))
    expect(screen.getAllByRole('link').map((link) => link.textContent)).toEqual(['Brown bread', 'Eggs', 'Milk'])
  })
})
