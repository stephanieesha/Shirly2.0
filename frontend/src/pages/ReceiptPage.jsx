import { useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useSelector } from 'react-redux'
import receiptService, { errorMessage } from '../features/receipts/receiptService'
import itemService from '../features/items/itemService'
import { toReviewLines, lineProblem, linesTotal, buildAnswer } from '../features/receipts/reviewLines'
import { describeUploadProblem } from '../features/receipts/uploadProblem'

const money = (amount) =>
  `₦${Number(amount || 0).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`

// Today as YYYY-MM-DD on the person's own clock, which is what a date box works in.
const localToday = () => new Date().toLocaleDateString('en-CA')

const showDate = (date) =>
  new Date(`${date}T12:00:00`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })

// The reader's note that the lines do not add up to the total goes stale as soon as a price is
// fixed, so the page works that out again from the lines and leaves this note out.
const isTotalNote = (note) => note.startsWith('The items add up to ')

function ReceiptPage() {
  const navigate = useNavigate()
  const { user } = useSelector((state) => state.auth)
  const fileInput = useRef(null)
  const lastPhoto = useRef(null)
  const problemBox = useRef(null)

  const [step, setStep] = useState('choose') // choose, reading, review, saving, done
  const [error, setError] = useState('')
  // Set, together with the step 'choose', when a photo could not be read. Cleared when the next one is sent.
  const [uploadProblem, setUploadProblem] = useState(null)
  const [receipt, setReceipt] = useState(null)
  const [lines, setLines] = useState([])
  const [date, setDate] = useState('')
  const [readsLeft, setReadsLeft] = useState(null)
  const [result, setResult] = useState(null)
  const [myItems, setMyItems] = useState([])

  useEffect(() => {
    if (!user) { navigate('/login'); return }
    itemService.getItems({ includeDisabled: false }, user.token)
      .then(setMyItems)
      .catch(() => setError('Your items could not be loaded. Reload the page and try again.'))
  }, [user, navigate])

  // The problem appears where the button that was just pressed used to be, so move there.
  useEffect(() => {
    if (uploadProblem && problemBox.current) problemBox.current.focus()
  }, [uploadProblem])

  const itemChoices = useMemo(
    () => [...myItems].sort((a, b) => a.name.localeCompare(b.name)),
    [myItems]
  )

  // Sends a photo to be read. Also sends the same photo again after a problem that may pass.
  const readPhoto = async (file) => {
    lastPhoto.current = file
    setError('')
    setUploadProblem(null)
    setStep('reading')
    try {
      const data = await receiptService.uploadReceipt(file, user.token)
      setReceipt(data.receipt)
      setLines(toReviewLines(data.receipt))
      setDate(data.receipt.date || localToday())
      setReadsLeft(data.remainingToday)
      setStep('review')
    } catch (err) {
      setUploadProblem(describeUploadProblem(err))
      setStep('choose')
    }
  }

  const onPhoto = (event) => {
    const file = event.target.files && event.target.files[0]
    if (file) readPhoto(file)
  }

  const changeLine = (key, changes) =>
    setLines((current) => current.map((line) => (line.key === key ? { ...line, ...changes } : line)))

  const removeLine = (key) => setLines((current) => current.filter((line) => line.key !== key))

  const startOver = () => {
    setError('')
    setStep('choose')
  }

  const problems = lines.map(lineProblem)
  const problemCount = problems.filter(Boolean).length
  const total = linesTotal(lines)
  const blocked = lines.length === 0 || problemCount > 0 || !date

  const onApprove = async () => {
    setError('')
    setStep('saving')
    try {
      const data = await receiptService.approveReceipt(receipt.id, buildAnswer(lines, date), user.token)
      setResult(data)
      setStep('done')
    } catch (err) {
      setError(errorMessage(err))
      setStep('review')
    }
  }

  const notes = receipt ? receipt.warnings.filter((note) => !isTotalNote(note)) : []
  const printedTotal = receipt && receipt.total !== null && receipt.total !== undefined ? receipt.total : null
  const totalsMatch = printedTotal !== null && Math.abs(total - printedTotal) <= Math.max(0.05, printedTotal * 0.02)
  const saving = step === 'saving'

  return (
    <div style={s.app}>
      <div style={s.topbar}>
        <button style={s.backBtn} onClick={() => navigate('/dashboard')}>← Dashboard</button>
        <div style={s.logo}>Shirl<span style={s.logoAccent}>y</span></div>
      </div>

      <div style={s.body}>
        <div>
          <h1 style={s.pageTitle}>Scan a receipt</h1>
          <p style={s.pageSub}>Shirly reads your receipt, you check each line, and it is saved to your shopping history.</p>
        </div>

        {error && <div role='alert' style={s.errorBox}>{error}</div>}

        {step === 'choose' && (
          <input
            ref={fileInput}
            type='file'
            accept='image/jpeg,image/png,image/webp'
            aria-label='Receipt photo'
            onChange={onPhoto}
            style={{ display: 'none' }}
          />
        )}

        {step === 'choose' && !uploadProblem && (
          <div style={s.card}>
            <div style={s.cardIcon}>🧾</div>
            <div style={s.cardTitle}>Choose a photo of your receipt</div>
            <div style={s.cardSub}>JPEG, PNG or WebP. Lay the receipt flat and get all of it in the photo.</div>
            <button style={s.primaryBtn} onClick={() => fileInput.current.click()}>Choose a photo</button>
          </div>
        )}

        {uploadProblem && (
          <div ref={problemBox} tabIndex={-1} role='alert' className='problemPanel' style={s.problemCard}>
            <div style={s.problemTitle}>{uploadProblem.title}</div>
            <div style={s.problemMessage}>{uploadProblem.message}</div>
            {uploadProblem.tips.length > 0 && (
              <div style={s.tips}>
                <div style={s.tipsTitle}>For a better photo</div>
                <ul style={s.tipList}>
                  {uploadProblem.tips.map((tip) => <li key={tip}>{tip}</li>)}
                </ul>
              </div>
            )}
            {uploadProblem.note && <div style={s.problemNote}>{uploadProblem.note}</div>}
            <div style={s.actions}>
              {uploadProblem.retry && (
                <button style={s.primaryBtn} onClick={() => readPhoto(lastPhoto.current)}>Try again</button>
              )}
              {uploadProblem.chooseAgain ? (
                <button
                  style={uploadProblem.retry ? s.secondaryBtn : s.primaryBtn}
                  onClick={() => fileInput.current.click()}
                >
                  Choose another photo
                </button>
              ) : (
                <button style={s.primaryBtn} onClick={() => navigate('/dashboard')}>Back to dashboard</button>
              )}
            </div>
          </div>
        )}

        {step === 'reading' && (
          <div style={s.card} role='status'>
            <div className='loadingSpinner' style={s.spinner} />
            <div style={s.cardTitle}>Reading your receipt…</div>
            <div style={s.cardSub}>This can take a minute or two. Keep this page open.</div>
          </div>
        )}

        {(step === 'review' || saving) && receipt && (
          <>
            <div style={s.summaryCard}>
              <div>
                <div style={s.storeName}>{receipt.store || 'Your receipt'}</div>
                <div style={s.meta}>
                  {lines.length} {lines.length === 1 ? 'line' : 'lines'}
                  {readsLeft !== null && ` · ${readsLeft} ${readsLeft === 1 ? 'read' : 'reads'} left today`}
                </div>
              </div>
              <div style={s.field}>
                <label htmlFor='receipt-date' style={s.label}>Date of purchase</label>
                <input
                  id='receipt-date'
                  style={s.input}
                  type='date'
                  value={date}
                  max={localToday()}
                  onChange={(e) => setDate(e.target.value)}
                  disabled={saving}
                />
              </div>
            </div>

            {notes.length > 0 && (
              <div style={s.noteBox}>
                {notes.map((note) => <div key={note}>{note}</div>)}
              </div>
            )}

            {lines.length === 0 ? (
              <div style={s.card}>
                <div style={s.cardTitle}>You removed every line</div>
                <div style={s.cardSub}>There is nothing left to save. Start over with another photo.</div>
              </div>
            ) : (
              <div style={s.lineList}>
                {lines.map((line, index) => (
                  <div key={line.key} style={{ ...s.line, ...(problems[index] ? s.lineProblem : {}) }}>
                    <div style={s.lineTop}>
                      <div>
                        <span style={s.printed}>On the receipt</span>
                        <div style={s.printedName}>{line.name}</div>
                      </div>
                      <button
                        style={s.removeBtn}
                        onClick={() => removeLine(line.key)}
                        disabled={saving}
                        aria-label={`Remove ${line.name}`}
                      >Remove</button>
                    </div>

                    <div style={s.lineFields}>
                      <div style={{ ...s.field, flex: '1 1 260px' }}>
                        <label htmlFor={`item-${line.key}`} style={s.label}>Item</label>
                        <select
                          id={`item-${line.key}`}
                          style={s.input}
                          value={line.itemId}
                          onChange={(e) => changeLine(line.key, { itemId: e.target.value, checked: true })}
                          disabled={saving}
                          aria-label={`Item for ${line.name}`}
                        >
                          <option value=''>Choose an item…</option>
                          {line.itemId && !itemChoices.some((item) => item._id === line.itemId) && (
                            <option value={line.itemId}>{line.suggestion}</option>
                          )}
                          {itemChoices.map((item) => (
                            <option key={item._id} value={item._id}>
                              {item.name}{item.brand ? ` (${item.brand})` : ''}
                            </option>
                          ))}
                        </select>
                      </div>
                      <div style={{ ...s.field, flex: '0 0 84px' }}>
                        <label htmlFor={`qty-${line.key}`} style={s.label}>Quantity</label>
                        <input
                          id={`qty-${line.key}`}
                          style={s.input}
                          type='number'
                          inputMode='decimal'
                          min='0'
                          step='any'
                          value={line.quantity}
                          onChange={(e) => changeLine(line.key, { quantity: e.target.value, issues: [] })}
                          disabled={saving}
                          aria-label={`Quantity for ${line.name}`}
                        />
                      </div>
                      <div style={{ ...s.field, flex: '0 0 120px' }}>
                        <label htmlFor={`price-${line.key}`} style={s.label}>Price (₦)</label>
                        <input
                          id={`price-${line.key}`}
                          style={s.input}
                          type='number'
                          inputMode='decimal'
                          min='0'
                          step='any'
                          value={line.price}
                          onChange={(e) => changeLine(line.key, { price: e.target.value, issues: [] })}
                          disabled={saving}
                          aria-label={`Price (₦) for ${line.name}`}
                        />
                      </div>
                    </div>

                    {line.itemId && !line.checked && (
                      <div style={s.checkBox}>
                        <span>Looks like <b>{line.suggestion}</b>. Is that the right item?</span>
                        <button
                          style={s.confirmBtn}
                          onClick={() => changeLine(line.key, { checked: true })}
                          disabled={saving}
                          aria-label={`Confirm ${line.suggestion} for ${line.name}`}
                        >Yes, that's it</button>
                      </div>
                    )}
                    {line.issues.map((issue) => <div key={issue} style={s.issue}>{issue}</div>)}
                    {/* A close match already has its own question above, so it does not need this line too. */}
                    {problems[index] && !(line.itemId && !line.checked) && <div style={s.problem}>{problems[index]}</div>}
                  </div>
                ))}
              </div>
            )}

            {lines.length > 0 && (
              <div style={s.totalBar}>
                <span>Lines add up to <b>{money(total)}</b></span>
                {printedTotal !== null && (
                  <span style={{ color: totalsMatch ? '#27500A' : '#8A5A00' }}>
                    {totalsMatch
                      ? `✓ Matches the receipt total of ${money(printedTotal)}`
                      : `The receipt total is ${money(printedTotal)}`}
                  </span>
                )}
              </div>
            )}

            <div style={s.actions}>
              <button
                style={{ ...s.primaryBtn, opacity: blocked || saving ? 0.6 : 1, cursor: blocked || saving ? 'not-allowed' : 'pointer' }}
                onClick={onApprove}
                disabled={blocked || saving}
              >
                {saving ? 'Saving…' : `Approve and save ${lines.length} ${lines.length === 1 ? 'line' : 'lines'}`}
              </button>
              <button style={s.secondaryBtn} onClick={startOver} disabled={saving}>Discard and start over</button>
            </div>
            {lines.length > 0 && problemCount > 0 && (
              <div style={s.hint}>
                {problemCount} {problemCount === 1 ? 'line needs' : 'lines need'} attention before this can be saved.
              </div>
            )}
          </>
        )}

        {step === 'done' && result && (
          <div style={s.card}>
            <div style={s.cardIcon}>✅</div>
            <div style={s.cardTitle}>Saved to your history</div>
            <div style={s.cardSub}>
              {result.saved.length} {result.saved.length === 1 ? 'item' : 'items'} · {money(result.total)} · {showDate(result.receipt.date)}
            </div>
            <ul style={s.savedList}>
              {result.saved.map((line) => (
                <li key={line.itemId} style={s.savedRow}>
                  <span>{line.name} × {line.quantity}</span>
                  <span>{money(line.price)}</span>
                </li>
              ))}
            </ul>
            <div style={s.actions}>
              <button style={s.primaryBtn} onClick={startOver}>Scan another receipt</button>
              <button style={s.secondaryBtn} onClick={() => navigate('/dashboard')}>Back to dashboard</button>
            </div>
          </div>
        )}
      </div>
    </div>
  )
}

const s = {
  app: { fontFamily: 'sans-serif', background: '#FAF7F2', minHeight: '100vh' },
  topbar: { display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '13px 20px', background: '#3D2B1F' },
  backBtn: { fontSize: '13px', color: '#C8B09A', background: 'none', border: 'none', cursor: 'pointer' },
  logo: { fontFamily: 'Georgia, serif', fontSize: '20px', fontWeight: '600', color: '#FAF0E4' },
  logoAccent: { color: '#C87941' },
  body: { padding: '20px', display: 'flex', flexDirection: 'column', gap: '16px', maxWidth: '760px', margin: '0 auto' },
  pageTitle: { fontFamily: 'Georgia, serif', fontSize: '22px', fontWeight: '600', color: '#2A1E14', margin: 0 },
  pageSub: { fontSize: '13px', color: '#8C6F5A', margin: '3px 0 0' },
  errorBox: { background: '#FBEDE6', border: '0.5px solid #E3B7A0', color: '#7A2E10', borderRadius: '10px', padding: '12px 14px', fontSize: '13px' },
  problemCard: { background: '#FBEDE6', border: '0.5px solid #E3B7A0', borderRadius: '14px', padding: '22px 20px', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '8px', textAlign: 'center' },
  problemTitle: { fontSize: '16px', fontWeight: '500', color: '#7A2E10' },
  problemMessage: { fontSize: '14px', color: '#7A2E10', maxWidth: '460px' },
  tips: { background: '#fff', border: '0.5px solid #E3B7A0', borderRadius: '10px', padding: '10px 14px', textAlign: 'left', maxWidth: '460px', width: '100%', boxSizing: 'border-box' },
  tipsTitle: { fontSize: '12px', fontWeight: '500', color: '#8C6F5A', marginBottom: '4px' },
  tipList: { margin: 0, paddingLeft: '18px', listStyleType: 'disc', fontSize: '13px', color: '#3D2B1F', lineHeight: 1.6 },
  problemNote: { fontSize: '12px', color: '#8C6F5A' },
  card: { background: '#fff', border: '0.5px solid #E2D5C3', borderRadius: '14px', padding: '28px 20px', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '8px', textAlign: 'center' },
  cardIcon: { fontSize: '34px' },
  cardTitle: { fontSize: '16px', fontWeight: '500', color: '#2A1E14' },
  cardSub: { fontSize: '13px', color: '#9C7E6A', maxWidth: '420px' },
  spinner: { width: '30px', height: '30px', borderWidth: '4px', borderColor: '#C87941 transparent #3D2B1F transparent' },
  primaryBtn: { padding: '10px 20px', background: '#C87941', color: '#fff', border: 'none', borderRadius: '8px', fontSize: '14px', fontWeight: '500', cursor: 'pointer', marginTop: '6px' },
  secondaryBtn: { padding: '10px 16px', background: '#F7F0E6', color: '#6B5040', border: '0.5px solid #D4C4B0', borderRadius: '8px', fontSize: '13px', cursor: 'pointer', marginTop: '6px' },
  summaryCard: { background: '#fff', border: '0.5px solid #E2D5C3', borderRadius: '14px', padding: '14px 16px', display: 'flex', alignItems: 'flex-end', justifyContent: 'space-between', flexWrap: 'wrap', gap: '12px' },
  storeName: { fontFamily: 'Georgia, serif', fontSize: '18px', fontWeight: '600', color: '#2A1E14' },
  meta: { fontSize: '12px', color: '#9C7E6A', marginTop: '3px' },
  noteBox: { background: '#FFF6E0', border: '0.5px solid #E8D29A', color: '#6B4E00', borderRadius: '10px', padding: '10px 14px', fontSize: '13px', display: 'flex', flexDirection: 'column', gap: '4px' },
  lineList: { display: 'flex', flexDirection: 'column', gap: '10px' },
  line: { background: '#fff', border: '0.5px solid #E2D5C3', borderRadius: '14px', padding: '12px 14px', display: 'flex', flexDirection: 'column', gap: '10px' },
  lineProblem: { border: '0.5px solid #E3B7A0' },
  lineTop: { display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: '10px' },
  printed: { fontSize: '11px', color: '#9C7E6A', textTransform: 'uppercase', letterSpacing: '0.5px' },
  printedName: { fontSize: '14px', fontWeight: '500', color: '#2A1E14', marginTop: '2px', wordBreak: 'break-word' },
  removeBtn: { padding: '5px 10px', background: 'none', border: '0.5px solid #D4C4B0', borderRadius: '6px', fontSize: '12px', color: '#9C7E6A', cursor: 'pointer', whiteSpace: 'nowrap' },
  lineFields: { display: 'flex', gap: '10px', flexWrap: 'wrap' },
  field: { display: 'flex', flexDirection: 'column', gap: '4px' },
  label: { fontSize: '12px', fontWeight: '500', color: '#8C6F5A' },
  input: { padding: '9px 10px', border: '0.5px solid #D4C4B0', borderRadius: '8px', fontSize: '14px', color: '#2A1E14', background: '#FDFAF7', fontFamily: 'sans-serif', minWidth: 0, width: '100%', boxSizing: 'border-box' },
  checkBox: { background: '#FFF6E0', border: '0.5px solid #E8D29A', borderRadius: '8px', padding: '8px 10px', fontSize: '13px', color: '#6B4E00', display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '8px' },
  confirmBtn: { padding: '5px 10px', background: '#3D2B1F', color: '#FAF0E4', border: 'none', borderRadius: '6px', fontSize: '12px', fontWeight: '500', cursor: 'pointer' },
  issue: { fontSize: '12px', color: '#8C6F5A' },
  problem: { fontSize: '12px', color: '#B5541E', fontWeight: '500' },
  totalBar: { background: '#F7F0E6', border: '0.5px solid #E2D5C3', borderRadius: '10px', padding: '10px 14px', fontSize: '13px', color: '#3D2B1F', display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: '6px' },
  actions: { display: 'flex', gap: '10px', flexWrap: 'wrap', justifyContent: 'center' },
  hint: { fontSize: '12px', color: '#B5541E', textAlign: 'center' },
  savedList: { listStyle: 'none', padding: 0, margin: '8px 0 0', width: '100%', maxWidth: '420px', textAlign: 'left' },
  savedRow: { display: 'flex', justifyContent: 'space-between', gap: '10px', padding: '8px 0', borderTop: '0.5px solid #F0E8DC', fontSize: '13px', color: '#2A1E14' },
}

export default ReceiptPage
