"use client"

import { useEffect, useRef, useState } from "react"
import { FileUp } from "lucide-react"

interface FileDropZoneProps {
  /** The headline on the overlay: what dropping does. */
  title: string
  /** What can be dropped. */
  hint: string
  onFiles: (files: File[]) => void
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
export function FileDropZone({ title, hint, onFiles }: FileDropZoneProps) {
  const [active, setActive] = useState(false)
  // dragenter/dragleave fire for every child the pointer crosses; counting
  // them tells when the drag really left the window.
  const depth = useRef(0)
  const onFilesRef = useRef(onFiles)
  useEffect(() => {
    onFilesRef.current = onFiles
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
      if (event.dataTransfer) event.dataTransfer.dropEffect = "copy"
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
