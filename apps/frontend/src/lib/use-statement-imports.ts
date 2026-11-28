"use client"

import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react"
import { apiFetch } from "@/lib/api-client"
import { prepareStatementFiles } from "@/lib/statement-files"
import {
  quotaNotice,
  STATUS_POLL_INTERVAL_MS,
  type ImportQuota,
  type StatementImport,
} from "@/lib/statement-imports"

const ACTIVE_IMPORTS_URL = "/api/statement-imports?active=true"
const QUOTA_URL = "/api/statement-imports/quota"
const NOTE_SEEN_KEY = "minta:statement-import-note-seen"

const UPLOAD_FAILED_MESSAGE = "No pudimos subir el resumen. Probá otra vez."
const UNDO_FAILED_MESSAGE = "No pudimos deshacer la importación. Probá otra vez."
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

async function errorMessageOf(response: Response, fallback = UPLOAD_FAILED_MESSAGE): Promise<string> {
  try {
    const body = (await response.json()) as { message?: unknown }
    return typeof body.message === "string" ? body.message : fallback
  } catch {
    return fallback
  }
}

/**
 * `DELETE /api/statement-imports/:id`: undoes a whole import. Resolves to the
 * reason when it couldn't be undone, or null when it worked.
 */
export async function requestUndoImport(id: string): Promise<string | null> {
  try {
    const response = await apiFetch(`/api/statement-imports/${id}`, { method: "DELETE" })
    return response.ok ? null : await errorMessageOf(response, UNDO_FAILED_MESSAGE)
  } catch {
    return OFFLINE_MESSAGE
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
  const [quota, setQuota] = useState<ImportQuota | null>(null)
  const inputRef = useRef<HTMLInputElement>(null)
  const knownStatuses = useRef(new Map<string, StatementImport["status"]>())
  const onImportedRef = useRef(onImported)
  useEffect(() => {
    onImportedRef.current = onImported
  })

  // On the server (and while hydrating) the note is hidden; the client then
  // shows it if this browser never imported.
  const noteSeen = useSyncExternalStore(subscribeToNote, readNoteSeen, () => true)

  // The quota line is secondary too: when it can't load, nothing is shown
  // and the backend still refuses uploads over the limit.
  const refreshQuota = useCallback(async () => {
    try {
      const response = await apiFetch(QUOTA_URL)
      if (response.ok) setQuota((await response.json()) as ImportQuota)
    } catch {
      // Keep the last known quota.
    }
  }, [])

  const refresh = useCallback(async () => {
    try {
      const response = await apiFetch(ACTIVE_IMPORTS_URL)
      if (!response.ok) return
      const data = (await response.json()) as StatementImport[]

      const justImported = data.some((item) => {
        const before = knownStatuses.current.get(item.id)
        // Expenses are recorded when reading ends, whether or not some of
        // them still need review.
        return (
          before !== undefined &&
          before !== item.status &&
          (item.status === "COMPLETED" || item.status === "READY_FOR_REVIEW")
        )
      })
      // A failure on Minta's or the API's side gives its quota back.
      const justFailed = data.some(
        (item) => item.status === "FAILED" && knownStatuses.current.get(item.id) === "PROCESSING"
      )
      knownStatuses.current = new Map(data.map((item) => [item.id, item.status]))
      setImports(data)
      if (justImported) onImportedRef.current()
      if (justFailed) void refreshQuota()
    } catch {
      // Status cards are secondary: keep the last known state and retry on the next poll.
    }
  }, [refreshQuota])

  useEffect(() => {
    // Initial load of the status cards and the quota; setState happens after the fetches resolve.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void refresh()
    void refreshQuota()
  }, [refresh, refreshQuota])

  const anyProcessing = imports.some((item) => item.status === "PROCESSING")
  useEffect(() => {
    if (!anyProcessing) return
    const timer = window.setInterval(() => void refresh(), pollIntervalMs)
    return () => window.clearInterval(timer)
  }, [anyProcessing, pollIntervalMs, refresh])

  async function upload(picked: File[]) {
    if (picked.length === 0) return

    setUploading(true)
    setUploadError(null)
    try {
      const prepared = await prepareStatementFiles(picked)
      if (prepared.error !== undefined) {
        setUploadError(prepared.error)
        return
      }
      const form = new FormData()
      prepared.files.forEach((file) => form.append("files", file))
      const response = await apiFetch("/api/statement-imports", { method: "POST", body: form })
      if (response.status === 429) {
        const body = (await response.json().catch(() => ({}))) as { message?: unknown; quota?: ImportQuota }
        if (body.quota) setQuota(body.quota)
        // At the limit the quota line already says it; say it twice only when
        // the upload was refused for asking more than what's left.
        if (!body.quota || !quotaNotice(body.quota)?.exhausted) {
          setUploadError(typeof body.message === "string" ? body.message : UPLOAD_FAILED_MESSAGE)
        }
        return
      }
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
      void refreshQuota()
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

  /**
   * Undoes an import: its card goes and the Expenses reload. Resolves to the
   * reason when it couldn't be undone, for the confirmation dialog.
   */
  async function undo(id: string): Promise<string | null> {
    const failure = await requestUndoImport(id)
    if (failure) return failure
    setImports((previous) => previous.filter((item) => item.id !== id))
    onImportedRef.current()
    return null
  }

  function openPicker() {
    inputRef.current?.click()
  }

  return {
    imports,
    uploading,
    uploadError,
    showNote: !noteSeen,
    quotaNotice: quota ? quotaNotice(quota) : null,
    inputRef,
    upload,
    submitPassword,
    dismiss,
    undo,
    openPicker,
  }
}
