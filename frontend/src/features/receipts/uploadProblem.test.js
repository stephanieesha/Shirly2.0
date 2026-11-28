import { describeUploadProblem } from './uploadProblem'

// What axios throws when the server answered with an error, and when it did not answer at all.
const answered = (status, data) => ({
  isAxiosError: true,
  message: `Request failed with status code ${status}`,
  response: { status, data },
})
const unanswered = (code, message = 'Network Error') => ({ isAxiosError: true, code, message })

const PAGE = '<html><body><h1>502 Bad Gateway</h1></body></html>'

describe('a photo the server would not accept', () => {
  it('too large: says so in the server\'s words, with the real limit', () => {
    const problem = describeUploadProblem(
      answered(413, { message: 'That photo is larger than 5 MB. Crop it or take it again at a lower quality.' })
    )
    expect(problem).toMatchObject({
      kind: 'too-large',
      title: 'That photo is too big',
      message: 'That photo is larger than 5 MB. Crop it or take it again at a lower quality.',
      retry: false,
      chooseAgain: true,
    })
  })

  it('too large, stopped by something in front of the server: still says what to do', () => {
    const problem = describeUploadProblem(answered(413, PAGE))
    expect(problem.kind).toBe('too-large')
    expect(problem.message).toBe('That photo is too big to upload. Crop it or take it again at a lower quality.')
  })

  it('the wrong kind of file', () => {
    const problem = describeUploadProblem(answered(415, { message: 'Upload a JPEG, PNG or WebP photo of the receipt.' }))
    expect(problem).toMatchObject({
      kind: 'wrong-type',
      title: "That kind of file can't be read",
      message: 'Upload a JPEG, PNG or WebP photo of the receipt.',
      retry: false,
      chooseAgain: true,
    })
  })

  it('an iPhone photo gets the server\'s own advice for it', () => {
    const message = "iPhone HEIC photos can't be read. Take a screenshot of the photo, or set Camera > Formats to Most Compatible, then upload again."
    expect(describeUploadProblem(answered(415, { message })).message).toBe(message)
  })

  it('a photo that did not arrive properly', () => {
    const problem = describeUploadProblem(answered(400, { message: 'That file is empty.' }))
    expect(problem).toMatchObject({
      kind: 'bad-upload',
      title: "The photo didn't upload",
      message: 'That file is empty.',
      retry: false,
      chooseAgain: true,
    })
  })

  it('has its own words when the 400 came with no message', () => {
    expect(describeUploadProblem(answered(400, '')).message).toBe('The photo could not be sent. Choose it again.')
  })
})

describe('a photo that could not be read', () => {
  const said = "This doesn't look like a receipt. Upload a photo of a shopping receipt."
  const problem = describeUploadProblem(answered(422, { message: said }))

  it('says what happened, in the server\'s words', () => {
    expect(problem.kind).toBe('unreadable')
    expect(problem.title).toBe("We couldn't read that receipt")
    expect(problem.message).toBe(said)
  })

  it('says how to take a better photo', () => {
    expect(problem.tips).toEqual([
      'Lay the receipt flat on a plain surface.',
      'Use good light and avoid glare and shadows.',
      'Fit the whole receipt in the photo, from top to bottom.',
    ])
  })

  it('says the upload was not used up, which is true of every receipt that cannot be read', () => {
    expect(problem.note).toBe("This photo did not use up one of today's uploads.")
  })

  it('offers another photo, not the same one again', () => {
    expect(problem.chooseAgain).toBe(true)
    expect(problem.retry).toBe(false)
  })

  it('has its own words when the server sent none', () => {
    expect(describeUploadProblem(answered(422, {})).message).toBe('This photo could not be read as a receipt.')
  })
})

describe('the end of the day\'s uploads', () => {
  const said = 'You have used all 10 receipt uploads for today. You can upload again in about 5 hours.'
  const problem = describeUploadProblem(answered(429, { message: said }))

  it('says when the person can upload again, in the server\'s words', () => {
    expect(problem.kind).toBe('limit')
    expect(problem.title).toBe('No uploads left for today')
    expect(problem.message).toBe(said)
  })

  it('offers neither a new photo nor the same one, as both would be refused', () => {
    expect(problem.chooseAgain).toBe(false)
    expect(problem.retry).toBe(false)
  })

  it('has its own words when the server sent none', () => {
    expect(describeUploadProblem(answered(429, PAGE)).message).toBe("You have used all of today's receipt uploads. Try again tomorrow.")
  })
})

describe('a login that no longer works', () => {
  it('says to log in again, whatever the server called it', () => {
    const problem = describeUploadProblem(answered(401, { message: 'Not authorized' }))
    expect(problem).toMatchObject({
      kind: 'signed-out',
      title: 'You need to log in again',
      message: 'Your login has expired. Log out, log in again, then upload the photo.',
      retry: false,
      chooseAgain: false,
    })
  })
})

describe('reading that is not working right now', () => {
  it.each([500, 502, 503, 504])('%i: shows the server\'s message and offers to try again', (status) => {
    const problem = describeUploadProblem(answered(status, { message: 'Receipt reading is busy right now. Try again in a minute.' }))
    expect(problem).toMatchObject({
      kind: 'unavailable',
      title: "Receipt reading isn't working right now",
      message: 'Receipt reading is busy right now. Try again in a minute.',
      retry: true,
      chooseAgain: true,
    })
  })

  it.each([500, 502, 503, 504])('%i: has its own words when a page came back instead of a message', (status) => {
    const problem = describeUploadProblem(answered(status, PAGE))
    expect(problem.kind).toBe('unavailable')
    expect(problem.message).toBe('Reading is busy or unavailable. Try again in a minute.')
  })

  it('does not say that the upload was not used up, as it cannot know', () => {
    expect(describeUploadProblem(answered(503, { message: 'x' })).note).toBe('')
  })
})

describe('an answer nobody expected', () => {
  it('uses the server\'s message and offers to try again', () => {
    const problem = describeUploadProblem(answered(404, { message: 'Not found.' }))
    expect(problem).toMatchObject({ kind: 'other', title: 'Something went wrong', message: 'Not found.', retry: true, chooseAgain: true })
  })

  it('has its own words when there is no message', () => {
    expect(describeUploadProblem(answered(409, undefined)).message).toBe('The photo could not be sent. Try again.')
  })
})

describe('no answer at all', () => {
  it.each(['ECONNABORTED', 'ETIMEDOUT'])('%s: says it took too long and offers to try again', (code) => {
    const problem = describeUploadProblem(unanswered(code, 'timeout of 150000ms exceeded'))
    expect(problem).toMatchObject({
      kind: 'slow',
      title: 'That took too long',
      message: 'Reading the receipt took too long. Try again, or use a smaller photo.',
      retry: true,
      chooseAgain: true,
    })
  })

  it('cannot reach the server: says to check the connection and offers to try again', () => {
    const problem = describeUploadProblem(unanswered('ERR_NETWORK'))
    expect(problem).toMatchObject({
      kind: 'offline',
      title: "Couldn't reach Shirly",
      message: 'Check your internet connection, then try again.',
      retry: true,
      chooseAgain: true,
    })
  })

  it('an error that was not a request at all is not blamed on the connection', () => {
    const problem = describeUploadProblem(new TypeError("Cannot read properties of undefined (reading 'append')"))
    expect(problem.kind).toBe('other')
    expect(problem.message).toBe('The photo could not be sent. Try again.')
  })

  it('nothing at all thrown', () => {
    expect(describeUploadProblem(undefined).kind).toBe('other')
    expect(describeUploadProblem(null).kind).toBe('other')
  })
})

describe('what the server sent', () => {
  it('is trimmed', () => {
    expect(describeUploadProblem(answered(413, { message: '  Too big.  ' })).message).toBe('Too big.')
  })

  it.each([
    ['nothing', undefined],
    ['an empty message', { message: '' }],
    ['a message of spaces', { message: '   ' }],
    ['a message that is not text', { message: { code: 5 } }],
    ['a page', PAGE],
  ])('falls back to our own words for %s', (_label, data) => {
    expect(describeUploadProblem(answered(413, data)).message).toBe(
      'That photo is too big to upload. Crop it or take it again at a lower quality.'
    )
  })
})

describe('every case', () => {
  const cases = [
    answered(400, {}), answered(401, {}), answered(404, {}), answered(413, {}), answered(415, {}),
    answered(422, {}), answered(429, {}), answered(500, {}), answered(503, {}), answered(504, PAGE),
    unanswered('ECONNABORTED'), unanswered('ERR_NETWORK'), new Error('boom'),
  ]

  it('has a title and a message, which are plain text', () => {
    for (const error of cases) {
      const problem = describeUploadProblem(error)
      expect(typeof problem.title).toBe('string')
      expect(problem.title.length).toBeGreaterThan(0)
      expect(typeof problem.message).toBe('string')
      expect(problem.message.length).toBeGreaterThan(0)
    }
  })

  it('never shows the wording axios makes up', () => {
    for (const error of cases) {
      const problem = describeUploadProblem(error)
      expect(problem.message).not.toMatch(/status code|Network Error|timeout of|boom/)
    }
  })

  it('gives photo tips only when the photo was the problem', () => {
    const withTips = cases.filter((error) => describeUploadProblem(error).tips.length > 0)
    expect(withTips.map((error) => error.response && error.response.status)).toEqual([422])
  })

  it('always gives the person a way forward', () => {
    for (const error of cases) {
      const problem = describeUploadProblem(error)
      // Either a button to try again or choose again, or (for the two that need something else
      // to change first) the page's way back.
      expect(problem.retry || problem.chooseAgain || ['limit', 'signed-out'].includes(problem.kind)).toBe(true)
    }
  })
})
