import axios from 'axios'

const API_URL = '/api/receipts/'

const getAuthHeader = (token) => ({
  headers: { Authorization: `Bearer ${token}` },
})

// The server gives the reader a minute and tries once more if that runs out, so it can take
// about two minutes to answer. This is a little longer, so a request that never gets an answer
// still ends, with a message the page can explain.
export const UPLOAD_TIMEOUT_MS = 150 * 1000

// Sends the photo in the form field "receipt". The server reads it and sends back the lines it found.
const uploadReceipt = async (file, token) => {
  const form = new FormData()
  form.append('receipt', file)
  const response = await axios.post(API_URL, form, { ...getAuthHeader(token), timeout: UPLOAD_TIMEOUT_MS })
  return response.data
}

// Sends the lines the person confirmed. The server adds them to the history of their items.
const approveReceipt = async (id, answer, token) => {
  const response = await axios.post(API_URL + id + '/approve', answer, getAuthHeader(token))
  return response.data
}

// The message the server sent with an error, or axios's own when the server could not be reached.
export const errorMessage = (error) =>
  (error.response && error.response.data && error.response.data.message) ||
  error.message ||
  'Something went wrong. Try again.'

const receiptService = { uploadReceipt, approveReceipt }

export default receiptService
