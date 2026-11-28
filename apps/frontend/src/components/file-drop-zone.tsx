"use client"

import { useEffect, useRef, useState } from "react"
import { Ban, FileUp } from "lucide-react"

interface FileDropZoneProps {
  /** The headline on the overlay: what dropping does. */
  title: string
  /** What can be dropped. */
  hint: string
  onFiles: (files: File[]) => void
  /**
   * Why nothing can be dropped right now (e.g. the monthly limit): the
   * overlay says it instead of inviting the drop, and drops are swallowed.
   */
  refusal?: string | null
}

function carriesFiles(event: DragEvent): boolean {
  return Array.from(event.dataTransfer?.types ?? []).includes("Files")
}

/**
 * Page-level drop zone (DESIGN.md, "File drop zone"): while files are dragged
 * anywhere over the page it shows a full-page overlay, and dropping them hands
 * them to `onFiles`. Drags without files (selected text, links) are ignored.
 * It only listens while mounted, so it belongs to the screen that renders it.
 */
export function FileDropZone({ title, hint, onFiles, refusal = null }: FileDropZoneProps) {
  const [active, setActive] = useState(false)
  // dragenter/dragleave fire for every child the pointer crosses; counting
  // them tells when the drag really left the window.
  const depth = useRef(0)
  const onFilesRef = useRef(onFiles)
  const refusedRef = useRef(refusal !== null)
  useEffect(() => {
    onFilesRef.current = onFiles
    refusedRef.current = refusal !== null
  })

  useEffect(() => {
    function onDragEnter(event: DragEvent) {
      if (!carriesFiles(event)) return
      event.preventDefault()
      depth.current += 1
      setActive(true)
    }
    function onDragOver(event: DragEvent) {
      if (!carriesFiles(event)) return
      // Without this the browser opens the file instead of dropping it here.
      event.preventDefault()
      if (event.dataTransfer) event.dataTransfer.dropEffect = refusedRef.current ? "none" : "copy"
    }
    function onDragLeave(event: DragEvent) {
      if (!carriesFiles(event)) return
      depth.current = Math.max(0, depth.current - 1)
      if (depth.current === 0) setActive(false)
    }
    function onDrop(event: DragEvent) {
      if (!carriesFiles(event)) return
      event.preventDefault()
      depth.current = 0
      setActive(false)
      if (refusedRef.current) return
      const files = Array.from(event.dataTransfer?.files ?? [])
      if (files.length > 0) onFilesRef.current(files)
    }
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        depth.current = 0
        setActive(false)
      }
    }

    window.addEventListener("dragenter", onDragEnter)
    window.addEventListener("dragover", onDragOver)
    window.addEventListener("dragleave", onDragLeave)
    window.addEventListener("drop", onDrop)
    window.addEventListener("keydown", onKeyDown)
    return () => {
      window.removeEventListener("dragenter", onDragEnter)
      window.removeEventListener("dragover", onDragOver)
      window.removeEventListener("dragleave", onDragLeave)
      window.removeEventListener("drop", onDrop)
      window.removeEventListener("keydown", onKeyDown)
    }
  }, [])

  if (!active) return null

  if (refusal !== null) {
    return (
      <div
        role="status"
        className="fixed inset-0 z-50 flex bg-background/80 p-4 backdrop-blur-sm animate-in fade-in duration-150 motion-reduce:animate-none sm:p-6"
      >
        <div className="flex flex-1 flex-col items-center justify-center gap-3 rounded-2xl border-2 border-dashed border-border bg-muted/40 px-6 text-center">
          <Ban aria-hidden className="size-8 text-muted-foreground" />
          <p className="max-w-sm text-base font-medium text-foreground">{refusal}</p>
        </div>
      </div>
    )
  }

  return (
    <div
      role="status"
      className="fixed inset-0 z-50 flex bg-background/80 p-4 backdrop-blur-sm animate-in fade-in duration-150 motion-reduce:animate-none sm:p-6"
    >
      <div className="flex flex-1 flex-col items-center justify-center gap-3 rounded-2xl border-2 border-dashed border-primary bg-primary/5 px-6 text-center">
        <FileUp aria-hidden className="size-8 text-primary" />
        <p className="text-lg font-semibold text-foreground">{title}</p>
        <p className="text-sm text-muted-foreground">{hint}</p>
      </div>
    </div>
  )
}
