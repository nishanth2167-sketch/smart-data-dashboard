// Everything to do with getting a file in: the button, window-wide drag-and-drop and the
// welcome screen. All of them just hand a File to App, so there is one reading and cleaning path.

import { Icon } from './Icon'
import { useEffect, useRef, useState, type ChangeEvent } from 'react'

const ACCEPT = '.csv,.tsv,.txt,.xlsx,.xls'

type OnFile = { onFile: (file: File) => void; isLoading: boolean }

// A button that opens the file picker.
export function UploadButton({ onFile, isLoading }: OnFile) {
  const input = useRef<HTMLInputElement>(null)

  const pick = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0]
    event.target.value = '' // lets the user pick the same file again
    if (file) onFile(file)
  }

  return (
    <>
      <button type="button" className="btn-primary" disabled={isLoading} onClick={() => input.current?.click()}>
        {isLoading ? 'Reading…' : <><Icon name="upload" /> Upload dataset</>}
      </button>
      <input ref={input} type="file" accept={ACCEPT} onChange={pick} hidden />
    </>
  )
}

// Only react to files being dragged, not to dragged text or links.
const hasFiles = (event: DragEvent) => !!event.dataTransfer?.types.includes('Files')

// Listens on the whole window. The overlay is only on screen while a file is being dragged.
export function DropOverlay({ onFile }: { onFile: (file: File) => void }) {
  const [dragging, setDragging] = useState(false)

  useEffect(() => {
    // dragenter and dragleave also fire each time the cursor crosses a child element, so we
    // count them: the file has left the window only when every "enter" has had its "leave".
    let depth = 0
    const hide = () => {
      depth = 0
      setDragging(false)
    }
    const enter = (event: DragEvent) => {
      if (!hasFiles(event)) return
      depth += 1
      setDragging(true)
    }
    const over = (event: DragEvent) => {
      if (hasFiles(event)) event.preventDefault() // allows the drop
    }
    const leave = (event: DragEvent) => {
      if (!hasFiles(event)) return
      depth = Math.max(0, depth - 1)
      if (depth === 0) setDragging(false)
    }
    const drop = (event: DragEvent) => {
      if (!hasFiles(event)) return
      event.preventDefault() // stops the browser opening the file
      hide()
      const file = event.dataTransfer?.files[0] // only the first file is used
      if (file) onFile(file)
    }
    const key = (event: KeyboardEvent) => {
      if (event.key === 'Escape') hide()
    }
    // Safety net in case a "leave" gets lost: the mouse sends no "move" events during a drag,
    // so one means the drag is over.
    window.addEventListener('mousemove', hide)
    window.addEventListener('dragenter', enter)
    window.addEventListener('dragover', over)
    window.addEventListener('dragleave', leave)
    window.addEventListener('drop', drop)
    window.addEventListener('keydown', key)
    return () => {
      window.removeEventListener('mousemove', hide)
      window.removeEventListener('dragenter', enter)
      window.removeEventListener('dragover', over)
      window.removeEventListener('dragleave', leave)
      window.removeEventListener('drop', drop)
      window.removeEventListener('keydown', key)
    }
  }, [onFile])

  if (!dragging) return null
  return (
    <div className="drop-overlay">
      <div className="drop-box">
        <Icon name="upload" size={24} />
        <strong>Drop to upload</strong>
      </div>
    </div>
  )
}

// Shown until a file has been loaded.
export function WelcomeScreen({ onFile, isLoading }: OnFile) {
  return (
    <section className="welcome-screen">
      <h1>Upload your spreadsheet</h1>
      {isLoading ? (
        <div className="welcome-loading" role="status">
          <div className="spinner" />
          <p>Reading your file…</p>
        </div>
      ) : (
        <>
          <p>CSV, text or Excel. We tidy it up and build the dashboard. The file is read in your browser and never sent anywhere.</p>
          <UploadButton onFile={onFile} isLoading={isLoading} />
          <p className="welcome-hint">or drop a file anywhere</p>
        </>
      )}
    </section>
  )
}
