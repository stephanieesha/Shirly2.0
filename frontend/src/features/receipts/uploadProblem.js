// Turns whatever went wrong while sending a receipt photo into something the person can act on:
// what happened, what to do about it, and which buttons the page should offer.
//
//   kind          a short name for the case, so the page and the tests can tell them apart
//   title         what happened, in a few words
//   message       the detail, in the server's words when it sent some
//   tips          how to take a better photo (only when the photo itself was the problem)
//   note          anything else worth knowing
//   retry         sending the same photo again could work
//   chooseAgain   choosing another photo could work (false when nothing the person
//                 uploads will be accepted until something else changes)

const PHOTO_TIPS = [
  'Lay the receipt flat on a plain surface.',
  'Use good light and avoid glare and shadows.',
  'Fit the whole receipt in the photo, from top to bottom.',
]

// The message the server sent, when it sent one. A proxy or a crashed server answers with a page
// of its own instead, and axios's own text ("Request failed with status code 504") helps nobody.
const serverMessage = (response) => {
  const data = response.data
  return data && typeof data.message === 'string' ? data.message.trim() : ''
}

const problemOf = (kind, title, message, more = {}) => ({
  kind,
  title,
  message,
  tips: [],
  note: '',
  retry: false,
  chooseAgain: true,
  ...more,
})

export const describeUploadProblem = (error) => {
  if (error && error.response) {
    const status = error.response.status
    const said = serverMessage(error.response)

    if (status === 401) {
      return problemOf(
        'signed-out',
        'You need to log in again',
        'Your login has expired. Log out, log in again, then upload the photo.',
        { chooseAgain: false }
      )
    }
    if (status === 429) {
      return problemOf(
        'limit',
        'No uploads left for today',
        said || "You have used all of today's receipt uploads. Try again tomorrow.",
        { chooseAgain: false }
      )
    }
    if (status === 413) {
      return problemOf(
        'too-large',
        'That photo is too big',
        said || 'That photo is too big to upload. Crop it or take it again at a lower quality.'
      )
    }
    if (status === 415) {
      return problemOf(
        'wrong-type',
        "That kind of file can't be read",
        said || 'Upload a JPEG, PNG or WebP photo of the receipt.'
      )
    }
    if (status === 422) {
      // The server marks a receipt it could not read as failed, so it is not counted in the
      // day's uploads (see uploadReceipt in the receipt controller).
      return problemOf(
        'unreadable',
        "We couldn't read that receipt",
        said || 'This photo could not be read as a receipt.',
        { tips: PHOTO_TIPS, note: "This photo did not use up one of today's uploads." }
      )
    }
    if (status === 400) {
      return problemOf(
        'bad-upload',
        "The photo didn't upload",
        said || 'The photo could not be sent. Choose it again.'
      )
    }
    if (status >= 500) {
      return problemOf(
        'unavailable',
        "Receipt reading isn't working right now",
        said || 'Reading is busy or unavailable. Try again in a minute.',
        { retry: true }
      )
    }
    return problemOf('other', 'Something went wrong', said || 'The photo could not be sent. Try again.', { retry: true })
  }

  // No answer at all: the request was sent and nothing came back.
  if (error && error.isAxiosError) {
    if (error.code === 'ECONNABORTED' || error.code === 'ETIMEDOUT') {
      return problemOf(
        'slow',
        'That took too long',
        'Reading the receipt took too long. Try again, or use a smaller photo.',
        { retry: true }
      )
    }
    return problemOf(
      'offline',
      "Couldn't reach Shirly",
      'Check your internet connection, then try again.',
      { retry: true }
    )
  }

  // Not a failed request at all, so there is nothing more to say about it.
  return problemOf('other', 'Something went wrong', 'The photo could not be sent. Try again.', { retry: true })
}
