"use client"

import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react"
import { apiFetch } from "@/lib/api-client"
import { STATUS_POLL_INTERVAL_MS, type StatementImport } from "@/lib/statement-imports"

const ACTIVE_IMPORTS_URL = "/api/statement-imports?active=true"
const NOTE_SEEN_KEY = "minta:statement-import-note-seen"

export const NOT_A_PDF_MESSAGE = "Por ahora podés importar resúmenes en PDF."
const UPLOAD_FAILED_MESSAGE = "No pudimos subir el resumen. Probá otra vez."
const PASSWORD_FAILED_MESSAGE = "No pudimos abrir el PDF. Probá otra vez."
const OFFLINE_MESSAGE = "Sin conexión con el servidor. Revisá tu internet y probá otra vez."

// "Has this browser already imported a Statement?" lives in localStorage: the
// first-import note only needs to be shown until then. Reads and writes are
// guarded because storage can be unavailable (private mode, blocked data).
const noteListeners = new Set<() => void>()

function readNoteSeen(): boolean {
  try {
    return window.localStorage.getItem(NOTE_SEEN_KEY) === "1"
  } catch {
    return false
  }
}

function markNoteSeen() {
  try {
    window.localStorage.setItem(NOTE_SEEN_KEY, "1")
  } catch {
    // Without storage the note just keeps showing.
  }
  noteListeners.forEach((listener) => listener())
}

function subscribeToNote(listener: () => void) {
  noteListeners.add(listener)
  return () => noteListeners.delete(listener)
}

function isPdf(file: File): boolean {
  return file.type === "application/pdf" || file.name.toLowerCase().endsWith(".pdf")
}

async function errorMessageOf(response: Response, fallback = UPLOAD_FAILED_MESSAGE): Promise<string> {
  try {
    const body = (await response.json()) as { message?: unknown }
    return typeof body.message === "string" ? body.message : fallback
  } catch {
    return fallback
  }
}

interface UseStatementImportsOptions {
  /** Called when an import finishes recording Expenses, to reload them. */
  onImported: () => void
  pollIntervalMs?: number
}

/**
 * Client state of Statement Imports on Gastos: the active imports for the
 * status cards (polled while one is being read), uploading picked files and
 * the hidden file input the "Importar resumen" button and "Reintentar" open.
 */
export function useStatementImports({
  onImported,
  pollIntervalMs = STATUS_POLL_INTERVAL_MS,
}: UseStatementImportsOptions) {
  const [imports, setImports] = useState<StatementImport[]>([])
  const [uploading, setUploading] = useState(false)
  const [uploadError, setUploadError] = useState<string | null>(null)
  const inputRef = useRef<HTMLInputElement>(null)
  const knownStatuses = useRef(new Map<string, StatementImport["status"]>())
  const onImportedRef = useRef(onImported)
  useEffect(() => {
    onImportedRef.current = onImported
  })

  // On the server (and while hydrating) the note is hidden; the client then
  // shows it if this browser never imported.
  const noteSeen = useSyncExternalStore(subscribeToNote, readNoteSeen, () => true)

  const refresh = useCallback(async () => {
    try {
      const response = await apiFetch(ACTIVE_IMPORTS_URL)
      if (!response.ok) return
      const data = (await response.json()) as StatementImport[]

      const justImported = data.some((item) => {
        const before = knownStatuses.current.get(item.id)
        return before !== undefined && before !== "COMPLETED" && item.status === "COMPLETED"
      })
      knownStatuses.current = new Map(data.map((item) => [item.id, item.status]))
      setImports(data)
      if (justImported) onImportedRef.current()
    } catch {
      // Status cards are secondary: keep the last known state and retry on the next poll.
    }
  }, [])

  useEffect(() => {
    // Initial load of the status cards; setState happens after the fetch resolves.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void refresh()
  }, [refresh])

  const anyProcessing = imports.some((item) => item.status === "PROCESSING")
  useEffect(() => {
    if (!anyProcessing) return
    const timer = window.setInterval(() => void refresh(), pollIntervalMs)
    return () => window.clearInterval(timer)
  }, [anyProcessing, pollIntervalMs, refresh])

  async function upload(files: File[]) {
    if (files.length === 0) return
    if (!files.every(isPdf)) {
      setUploadError(NOT_A_PDF_MESSAGE)
      return
    }

    const form = new FormData()
    files.forEach((file) => form.append("files", file))
    setUploading(true)
    setUploadError(null)
    try {
      const response = await apiFetch("/api/statement-imports", { method: "POST", body: form })
      if (!response.ok) {
        setUploadError(await errorMessageOf(response))
        return
      }
      markNoteSeen()
      await refresh()
    } catch {
      setUploadError(OFFLINE_MESSAGE)
    } finally {
      setUploading(false)
    }
  }

  /**
   * Sends the password of an import's encrypted PDF. Resolves to the error
   * to show (wrong password, offline…) or null once the import resumes.
   */
  async function submitPassword(id: string, password: string): Promise<string | null> {
    try {
      const response = await apiFetch(`/api/statement-imports/${id}/password`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ password }),
      })
      if (!response.ok) return await errorMessageOf(response, PASSWORD_FAILED_MESSAGE)
      await refresh()
      return null
    } catch {
      return OFFLINE_MESSAGE
    }
  }

  function dismiss(id: string) {
    setImports((previous) => previous.filter((item) => item.id !== id))
    void apiFetch(`/api/statement-imports/${id}/dismiss`, { method: "POST" }).catch(() => undefined)
  }

  function openPicker() {
    inputRef.current?.click()
  }

  return { imports, uploading, uploadError, showNote: !noteSeen, inputRef, upload, submitPassword, dismiss, openPicker }
}
