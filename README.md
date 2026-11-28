# Shirly 2.0

Shirly is a shopping list app that works out what you need to buy from how often you buy it. You keep your items in categories, each with a usual price and how often you buy it. Shirly shows what is due, tracks what you spend and how prices change, and can read a photo of a receipt to add a past shop to your history.

## What you can do

- **Keep items in categories.** Each item has a name, brand, price, quantity and how often you buy it, such as "weekly", "every 2 weeks" or "monthly".
- **Shop from a list that builds itself.** The shopping list shows the items that are due: never bought, or last bought at least as many days ago as their frequency. Mark each one bought or skipped, change its price or quantity, add a note, then save the trip. An item's name opens its details in a new tab, so the trip you are in the middle of is not lost.
- **See how prices change.** Each item keeps its purchase history, with a price chart and how the price moved since the last purchase.
- **Track stock.** The inventory page lists what is in stock and what is out, and you can set how many of each you have.
- **Scan a receipt.** Photograph a receipt, check what Shirly read, and save it to your history. See [Scanning a receipt](#scanning-a-receipt).
- **Remove and restore.** Removed items and categories go to a bin, where you can restore them or delete them for good.

## Built with

- Frontend: React 18 (Create React App), Redux Toolkit, React Router 6, axios
- Backend: Node.js, Express 4, MongoDB with Mongoose 8
- Login: JSON Web Tokens, valid for 30 days
- Receipt reading: the Anthropic API, through `@anthropic-ai/sdk`

## Set up

You need Node.js and npm (built and tested with Node 22 and npm 10) and a MongoDB database, either on your computer or hosted. Scanning receipts also needs an Anthropic API key.

1. Install the server's packages, from the project folder:

   ```
   npm install
   ```

2. Install the frontend's packages. The flag is needed because one of the frontend's packages asks for an older version of React than the app uses, and without it npm stops with an error.

   ```
   cd frontend && npm install --legacy-peer-deps
   ```

3. Create a file called `.env` in the project folder, which is the folder you start the server from:

   ```
   MONGO_URI=mongodb://localhost:27017/shirly
   JWT_SECRET=a-long-random-string
   PORT=4000
   ANTHROPIC_API_KEY=your-anthropic-api-key
   ```

4. Start the server and the frontend together, from the project folder:

   ```
   npm run dev
   ```

   Open http://localhost:3000, create an account and add your first category.

`npm run server` starts only the API, and `npm run client` starts only the frontend.

### Settings

| Name | Needed | Default | What it does |
| --- | --- | --- | --- |
| `MONGO_URI` | Yes | none | The MongoDB connection string. The server stops if it cannot connect. |
| `JWT_SECRET` | Yes | none | The secret that login tokens are signed with. |
| `PORT` | No | `5000` | The port the API listens on. The frontend's development server sends `/api` requests to port 4000, so set `PORT=4000` while developing. |
| `NODE_ENV` | No | none | Set to `production` and the server also serves the built frontend. |
| `ANTHROPIC_API_KEY` | For receipts | none | Without it, scanning a receipt answers "Receipt reading isn't set up on this server yet." Everything else works. |
| `ANTHROPIC_MODEL` | No | `claude-sonnet-5-5` | The model that reads receipts. |
| `RECEIPT_MAX_MB` | No | `5` | The largest receipt photo accepted, in megabytes. |
| `RECEIPT_LIMIT_PER_DAY` | No | `10` | How many receipts one person can upload in any 24 hours. |

### Running it for real

Build the frontend, then start the server with `NODE_ENV=production`. The one server then serves both the API and the app.

```
cd frontend && npm run build
```

```
cd .. && NODE_ENV=production npm start
```

The `build` script in the project's `package.json` runs `npm i` inside `frontend` without the flag. On a host that runs it, set the environment variable `NPM_CONFIG_LEGACY_PEER_DEPS=true` so that install does not stop.

## Scanning a receipt

Open **🧾 Scan receipt** on the shopping list.

1. **Choose a photo.** JPEG, PNG or WebP, up to 5 MB unless `RECEIPT_MAX_MB` says otherwise. iPhone HEIC photos are not read: take a screenshot of the photo, or set Camera > Formats to Most Compatible.
2. **Wait for it to be read.** Reading can take a minute or two.
3. **Check every line.** Shirly shows the store, the date and the lines it found, and matches each line to one of your items by name. A close match has to be confirmed. A line that matched nothing needs an item chosen, or it has to be removed. Quantities, prices and the date can be changed. Two lines for the same item are added together.
4. **Approve and save.** Each line is added to that item's purchase history on the receipt's date, and the item's stock and total spent go up. A receipt can be saved once.

The photo is sent to the Anthropic API to be read, and is not kept. What is stored is what was read from it (the store, date, total, the lines and any warnings) and the photo's file name, type and size.

### Limits

By default each person can upload 10 receipts in any 24 hours (`RECEIPT_LIMIT_PER_DAY` changes it). A photo that is refused or cannot be read does not use one up.

### When a receipt cannot be read

The page keeps the problem on screen, says what happened in plain words, and offers what could help.

| What happened | What the page says | What it offers |
| --- | --- | --- |
| The photo is not a receipt, or no lines could be read | We couldn't read that receipt, with tips for a better photo, and that the upload was not used up | Choose another photo |
| The photo is too big | That photo is too big, with the limit | Choose another photo |
| The file is not a JPEG, PNG or WebP photo | That kind of file can't be read | Choose another photo |
| The upload was empty or could not be read | The photo didn't upload | Choose another photo |
| All the day's uploads are used | No uploads left for today, and when you can upload again | Back to the dashboard |
| The login has expired | You need to log in again | Back to the dashboard |
| Reading is busy, slow or not set up on the server | Receipt reading isn't working right now | Try again with the same photo, or choose another |
| The server cannot be reached, or does not answer within 2.5 minutes | Couldn't reach Shirly, or that took too long | Try again with the same photo, or choose another |

## API

Every route except register and login needs the header `Authorization: Bearer <token>`, where the token comes from register or login. Errors come back as JSON with a `message` and a matching status code.

| Route | What it does |
| --- | --- |
| `POST /api/users/register`, `POST /api/users/login` | Create an account, or log in. |
| `GET /api/users/me` | The logged in user. |
| `GET /api/lists`, `POST /api/lists` | List, or create, categories. |
| `PUT /api/lists/:id`, `DELETE /api/lists/:id` | Rename a category, or move it to the bin. |
| `GET /api/lists/bin`, `PATCH /api/lists/:id/restore`, `DELETE /api/lists/:id/permanent` | The category bin: see it, restore from it, delete for good. |
| `GET /api/items`, `POST /api/items` | List items (`listId`, the category, and `includeDisabled` narrow it), or create one. |
| `GET /api/items/:id`, `PUT /api/items/:id`, `DELETE /api/items/:id` | Read, change, or remove one item. |
| `GET /api/items/generate` | The shopping list: the items that are due. |
| `POST /api/items/:id/buy`, `POST /api/items/:id/skip` | Record a purchase, or a skip, in the item's history. |
| `PATCH /api/items/:id/disable`, `PATCH /api/items/:id/enable`, `PATCH /api/items/:id/stock`, `DELETE /api/items/:id/permanent` | Bin an item, restore it, set its stock, or delete it for good. |
| `POST /api/receipts` | Send one photo, as multipart form data in the field `receipt`. Answers `201` with `{ receipt, remainingToday }`, where `receipt` has the `id`, store, date, total, warnings and the lines, each with the item it matched. |
| `POST /api/receipts/:id/approve` | Send `{ date, items: [{ itemId, quantity, price }] }`, where `price` is the whole line's price. Answers with `{ receipt, saved, total }`. |

## Tests

The server's tests need no database, network or API key. They use stand-ins for all three.

```
npm test
```

The frontend's tests run once with:

```
cd frontend && npm test -- --watchAll=false
```

## Project layout

```
backend/    the Express API
  config/       the database connection
  routes/       one file for each group of routes
  controllers/  what each route does
  models/       the Mongoose models
  middleware/   login check, receipt upload, error handler
  utils/        receipt reading, matching and checking
  tests/        the server's tests
frontend/   the React app
  src/pages/       one file for each screen
  src/features/    Redux state and the code that calls the API
  src/components/  parts shared between screens
```
