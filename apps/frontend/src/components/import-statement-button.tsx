"use client"

import type { RefObject } from "react"
import { FileUp, Info } from "lucide-react"
import { Button } from "@/components/ui/button"
import { STATEMENT_FILE_ACCEPT } from "@/lib/statement-files"

interface ImportStatementButtonProps {
  inputRef: RefObject<HTMLInputElement | null>
  uploading: boolean
  /** Shown until the first import: who reads the Statement and that it isn't kept (ADR 0008). */
  showNote: boolean
  /** The monthly quota line, shown when 2 or fewer imports remain; `exhausted` disables the picker. */
  quotaNotice?: { message: string; exhausted: boolean } | null
  onFilesPicked: (files: File[]) => void
}

/**
 * "Importar resumen": a secondary action in the Gastos header (manual entry
 * stays primary). It opens a hidden picker for PDFs and screenshots that
 * "Reintentar" reuses.
 */
export function ImportStatementButton({
  inputRef,
  uploading,
  showNote,
  quotaNotice,
  onFilesPicked,
}: ImportStatementButtonProps) {
  return (
    <div className="flex flex-col gap-2 sm:items-end">
      <input
        ref={inputRef}
        type="file"
        multiple
        accept={STATEMENT_FILE_ACCEPT}
        aria-label="Elegir resumen en PDF o capturas"
        tabIndex={-1}
        className="sr-only"
        onChange={(event) => {
          const files = Array.from(event.target.files ?? [])
          // Reset so picking the same file again (e.g. after a failure) fires a change.
          event.target.value = ""
          onFilesPicked(files)
        }}
      />
      <Button
        type="button"
        variant="outline"
        size="lg"
        className="w-full sm:w-auto"
        disabled={uploading || quotaNotice?.exhausted}
        onClick={() => inputRef.current?.click()}
      >
        <FileUp aria-hidden data-icon="inline-start" />
        {uploading ? "Subiendo…" : "Importar resumen"}
      </Button>
      {quotaNotice && (
        <p role="status" className="text-xs text-muted-foreground sm:text-right">
          {quotaNotice.message}
        </p>
      )}
      {showNote && (
        <p className="flex items-start gap-1.5 text-xs text-muted-foreground">
          <Info aria-hidden className="mt-px size-3.5 shrink-0" />
          <span>Leemos el resumen con Claude, de Anthropic. No guardamos el archivo.</span>
        </p>
      )}
    </div>
  )
}
