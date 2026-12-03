import { useState, type ChangeEvent, type DragEvent } from 'react'
import { AnimatePresence, motion } from 'motion/react'
import { PageHeader } from '../components/PageHeader'
import type { PageId } from '../navigation'

type UploadPageProps = {
  fileName: string
  rowCount: number
  columnCount: number
  isLoading: boolean
  error: string
  onFile: (file: File) => void
  onNavigate: (page: PageId) => void
}

export function UploadPage({
  fileName,
  rowCount,
  columnCount,
  isLoading,
  error,
  onFile,
  onNavigate,
}: UploadPageProps) {
  // Only the upload box cares about dragging, so it lives here.
  const [isDragging, setIsDragging] = useState(false)

  // Upload with the file picker
  const handleFileChange = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0]

    if (!file) return

    onFile(file)

    // Lets the user pick the same file again later
    event.target.value = ''
  }

  // Upload with drag-and-drop
  const handleDragOver = (event: DragEvent<HTMLLabelElement>) => {
    event.preventDefault()
    setIsDragging(true)
  }

  const handleDragLeave = (event: DragEvent<HTMLLabelElement>) => {
    // Ignore "leaving" caused by moving over a child element
    if (event.currentTarget.contains(event.relatedTarget as Node | null)) {
      return
    }
    setIsDragging(false)
  }

  const handleDrop = (event: DragEvent<HTMLLabelElement>) => {
    event.preventDefault()
    setIsDragging(false)

    const file = event.dataTransfer.files?.[0]
    if (file) onFile(file)
  }

  const uploadState = isLoading ? 'loading' : isDragging ? 'dragging' : 'idle'
  const hasData = rowCount > 0

  return (
    <>
      <PageHeader
        title="Upload dataset"
        subtitle="Add a CSV or Excel file and DataFlow will analyse it automatically."
      />

      <section className="upload-section">
        <motion.label
          className={`upload-box${isDragging ? ' dragging' : ''}`}
          onDragOver={handleDragOver}
          onDragLeave={handleDragLeave}
          onDrop={handleDrop}
          animate={{ scale: isDragging ? 1.02 : 1 }}
          whileTap={{ scale: 0.99 }}
          transition={{ type: 'spring', stiffness: 300, damping: 24 }}
        >
          <AnimatePresence mode="wait" initial={false}>
            <motion.div
              key={uploadState}
              className="upload-content"
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -8 }}
              transition={{ duration: 0.18 }}
            >
              {uploadState === 'loading' && (
                <>
                  <div className="spinner" />
                  <strong>Reading your file…</strong>
                  <span>This only takes a moment</span>
                </>
              )}

              {uploadState === 'dragging' && (
                <>
                  <span className="upload-icon">⇩</span>
                  <strong>Drop it here</strong>
                  <span>Release to upload</span>
                </>
              )}

              {uploadState === 'idle' && (
                <>
                  <span className="upload-icon">↑</span>
                  <strong>Choose a file or drag it here</strong>
                  <span>CSV or Excel files</span>
                </>
              )}
            </motion.div>
          </AnimatePresence>

          <input
            type="file"
            accept=".csv,.xlsx,.xls"
            onChange={handleFileChange}
          />
        </motion.label>

        <AnimatePresence mode="wait">
          {hasData && !isLoading ? (
            <motion.div
              key="success"
              className="success-row"
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0 }}
            >
              <div className="success-chip">
                <span className="success-icon">✓</span>
                {fileName} · {rowCount} rows × {columnCount} columns
              </div>

              <button
                type="button"
                className="btn-primary"
                onClick={() => onNavigate('dataset-summary')}
              >
                View dataset summary →
              </button>
            </motion.div>
          ) : fileName && !isLoading ? (
            <motion.p
              key="selected"
              className="file-name"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
            >
              Selected: {fileName}
            </motion.p>
          ) : null}
        </AnimatePresence>

        {error && (
          <motion.p
            className="error-message"
            role="alert"
            initial={{ opacity: 0, x: -8 }}
            animate={{ opacity: 1, x: 0 }}
          >
            {error}
          </motion.p>
        )}
      </section>

      <section className="tips-card">
        <h3>Before you upload</h3>
        <ul>
          <li>
            Accepted formats: <strong>.csv</strong>, <strong>.xlsx</strong> and{' '}
            <strong>.xls</strong>.
          </li>
          <li>Put your column names in the first row.</li>
          <li>For Excel files, the first sheet is used.</li>
          <li>Your file is read in your browser and is not sent anywhere.</li>
        </ul>
      </section>
    </>
  )
}
