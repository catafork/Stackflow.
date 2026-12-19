import { useEffect, useRef, useState } from 'react'
import { QrCode, ScanLine } from 'lucide-react'
import { Button, Modal } from './UI'
import { useAction } from '../../hooks/useClinical'
import {
  issueInvite,
  revokeInvite,
  listInvites,
  reviewInvite,
  redeemInvite,
  qrPrefix,
  decodeInvite,
} from '../../services/invitations'
import SchedulePreview from '../pharmacist/SchedulePreview'
import '../../styles/invitations.css'

const titles = {
  pharmacy: 'Pharmacist connection',
  activation: 'Prescription activation',
  family: 'Family invitation',
}
const time = (value) => new Date(value).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
function Code({ invite }) {
  const [expired, end] = useState(false)
  useEffect(() => {
    const timer = setTimeout(() => end(true), Math.max(0, invite.expiresAt - Date.now()))
    return () => clearTimeout(timer)
  }, [invite])
  const [url, set] = useState('')
  useEffect(() => {
    let live = true
    import('qrcode')
      .then(({ default: qr }) =>
        qr.toDataURL(qrPrefix + invite.token, { width: 300, margin: 4, errorCorrectionLevel: 'M' }),
      )
      .then((result) => {
        if (live) set(result)
      })
      .catch(() => {
        if (live) set('error')
      })
    return () => {
      live = false
    }
  }, [invite])
  if (expired) return <p role="status">Invitation expired. Create a new one to continue.</p>
  return (
    <div className="invite-code">
      <p>Open Medi Reminder and choose Scan or enter invitation. Share privately, once.</p>
      {url === 'error' ? (
        <p role="alert">QR unavailable. Use the code below.</p>
      ) : url ? (
        <img width="300" height="300" alt="Single-use invitation QR" src={url} />
      ) : (
        <p role="status">Preparing QR…</p>
      )}
      <output aria-label="Invitation code">
        {invite.code.slice(0, 5)} {invite.code.slice(5)}
      </output>
      <p>
        Expires at {time(invite.expiresAt)}. Reference {invite.id.slice(-6)}. Closing hides this code.
      </p>
    </div>
  )
}
export function IssueInvite({ type, resource, disabled, onIssued }) {
  const [invite, set] = useState(null)
  const [note, notify] = useState('')
  const { run, busy, error } = useAction()
  const close = () => {
    set(null)
    onIssued?.()
  }
  return (
    <>
      <Button
        className="secondary"
        disabled={disabled || busy}
        onClick={() =>
          run(async () => {
            notify('')
            set(await issueInvite(type, resource))
          })
        }
      >
        <QrCode size={20} />
        {{ pharmacy: 'Invite patient', activation: 'Create activation QR', family: 'Invite family' }[type]}
      </Button>
      {invite && (
        <Modal title={titles[type]} busy={busy} close={close}>
          {type === 'activation' && (
            <p>The schedule starts only after the selected patient reviews and activates it.</p>
          )}
          <Code invite={invite} />
          <div className="actions">
            <Button disabled={busy} onClick={close}>
              Done
            </Button>
            <Button
              className="secondary"
              disabled={busy}
              onClick={() =>
                run(async () => {
                  await revokeInvite(invite.id)
                  notify('Invitation revoked.')
                  set(null)
                })
              }
            >
              Revoke invitation
            </Button>
          </div>
          {error && <p role="alert">{error}</p>}
        </Modal>
      )}
      {!invite && error && <p role="alert">{error}</p>}
      {note && <p role="status">{note}</p>}
    </>
  )
}

export function ManageInvites() {
  const [revoked, notify] = useState(false)
  const [rows, set] = useState(null)
  const { run, busy, error } = useAction()
  return (
    <section className="preferences">
      <h2>Invitations</h2>
      <Button
        disabled={busy}
        className="secondary"
        onClick={() => run(async () => set((await listInvites()).active))}
      >
        Check active invitations
      </Button>
      {revoked && <p role="status">Invitation revoked.</p>}
      {rows?.length === 0 && <p>No active invitations.</p>}
      {rows?.map((row) => (
        <article key={row.id}>
          <strong>
            {titles[row.type]} · {row.id.slice(-6)}
          </strong>
          <p>
            Created {time(row.createdAt)} · Expires {time(row.expiresAt)}
          </p>
          <Button
            disabled={busy}
            className="secondary"
            onClick={() =>
              run(async () => {
                await revokeInvite(row.id)
                notify(true)
                set(rows.filter((r) => r.id !== row.id))
              })
            }
          >
            Revoke invitation
          </Button>
        </article>
      ))}
      {error && <p role="alert">{error}</p>}
    </section>
  )
}
function Camera({ found, stop }) {
  const video = useRef(null)
  const [failed, set] = useState(false)
  useEffect(() => {
    let live = true,
      stream,
      timer
    const release = () => stream?.getTracks().forEach((t) => t.stop())
    const scan = async () => {
      if (!live) return
      try {
        const v = video.current
        const value = v.readyState >= 2 && (await decodeInvite(v, v.videoWidth, v.videoHeight))
        if (!live) return
        if (value) {
          release()
          found(value)
          return
        }
        timer = setTimeout(scan, 350)
      } catch {
        release()
        if (live) set(true)
      }
    }
    async function start() {
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: { ideal: 'environment' } },
          audio: false,
        })
        if (!live) {
          release()
          return
        }
        video.current.srcObject = stream
        await video.current.play()
        scan()
      } catch {
        release()
        if (live) set(true)
      }
    }
    start()
    return () => {
      live = false
      clearTimeout(timer)
      release()
    }
  }, [found])
  return (
    <>
      {failed ? (
        <p role="alert">Camera unavailable. Use an image or the short code instead.</p>
      ) : (
        <video
          ref={video}
          className="invite-camera"
          muted
          playsInline
          aria-label="Point the camera at the invitation QR"
        />
      )}
      {!failed && <p role="status">Point your camera at the Medi Reminder QR.</p>}
      <Button className="secondary" onClick={stop}>
        Return to code entry
      </Button>
    </>
  )
}

function Redeem({ close, finish }) {
  const [camera, scan] = useState(false)
  const [code, set] = useState('')
  const [review, show] = useState(null)
  const { run, busy, error } = useAction()
  const { current: found } = useRef((secret) => {
    scan(false)
    run(async () => show({ ...(await reviewInvite(secret)), secret }))
  })
  return (
    <Modal title={review ? titles[review.type] : 'Review invitation'} close={close} busy={busy}>
      {review ? (
        <div className="invite-review">
          <small>Expires at {time(review.expiresAt)}</small>
          {review.pharmacist && <p>Pharmacist · {review.pharmacist}</p>}
          {review.type === 'pharmacy' && (
            <p>
              Confirm only if you recognize this pharmacist. They can create schedules and review or change
              the prescriptions they assign to you.
            </p>
          )}
          {review.type === 'family' && (
            <p>
              Send your name to the inviting patient for approval. You cannot see their records until they
              approve.
            </p>
          )}
          {review.form && (
            <>
              <SchedulePreview rx={review.form} />
              <p>
                Activation adds this prescription and its reminders. Your sharing permissions stay unchanged.
              </p>
            </>
          )}
          <Button
            disabled={busy}
            onClick={() =>
              run(async () => {
                await redeemInvite(review, review.secret)
                finish(
                  {
                    activation: 'Prescription activated.',
                    family: 'Request sent. Waiting for patient approval.',
                    pharmacy: 'Pharmacist connected.',
                  }[review.type],
                )
              })
            }
          >
            {
              {
                activation: 'Activate prescription',
                pharmacy: 'Approve pharmacist',
                family: 'Send connection request',
              }[review.type]
            }
          </Button>
          <Button disabled={busy} className="secondary" onClick={close}>
            Cancel
          </Button>
        </div>
      ) : camera ? (
        <Camera found={found} stop={() => scan(false)} />
      ) : (
        <>
          <p>Use a private invitation from someone you know. You can review it before confirming.</p>
          <div className="invite-review">
            <Button disabled={busy} onClick={() => scan(true)}>
              <ScanLine />
              Scan QR
            </Button>
            <label>
              Choose QR image
              <input
                type="file"
                accept="image/png,image/jpeg,image/webp"
                disabled={busy}
                onChange={(e) => {
                  const file = e.target.files[0]
                  e.target.value = ''
                  if (!file) return
                  run(async () => {
                    if (file.size > 8000000) throw new Error('Choose an image under 8 MB.')
                    const bitmap = await createImageBitmap(file)
                    try {
                      const secret = await decodeInvite(bitmap, bitmap.width, bitmap.height)
                      if (!secret) throw new Error('No Medi Reminder QR found. Try the short code.')
                      show({ ...(await reviewInvite(secret)), secret })
                    } finally {
                      bitmap.close()
                    }
                  })
                }}
              />
            </label>
            <form
              onSubmit={(e) => {
                e.preventDefault()
                found(code.replace(/[\s-]/g, '').toUpperCase())
              }}
            >
              <label>
                10-character invitation code
                <input
                  required
                  autoComplete="off"
                  autoCapitalize="characters"
                  spellCheck={false}
                  value={code}
                  maxLength={14}
                  onChange={(e) => set(e.target.value)}
                />
              </label>
              <Button className="secondary" disabled={busy} type="submit">
                Review code
              </Button>
            </form>
          </div>
        </>
      )}
      {busy && <p role="status">Checking…</p>}
      {error && <p role="alert">{error}</p>}
    </Modal>
  )
}
export function ReceiveInvite() {
  const [open, set] = useState(false)
  const [notice, notify] = useState('')
  return (
    <>
      <Button
        className="secondary"
        onClick={() => {
          notify('')
          set(true)
        }}
      >
        <ScanLine size={20} />
        Scan or enter invitation
      </Button>
      {open && (
        <Redeem
          close={() => set(false)}
          finish={(message) => {
            set(false)
            notify(message)
          }}
        />
      )}
      {notice && <p role="status">{notice}</p>}
    </>
  )
}
