import { File, FileImage, FileSpreadsheet, FileText } from 'lucide-react'

import type { AttachmentKind } from '@/lib/api'

export function FileIcon({ kind, className }: { kind: AttachmentKind; className?: string }) {
  if (kind === 'image') return <FileImage className={className} />
  if (kind === 'pdf' || kind === 'docx') return <FileText className={className} />
  if (kind === 'text') return <FileSpreadsheet className={className} />
  return <File className={className} />
}
