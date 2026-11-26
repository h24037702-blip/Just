import { uploadLibraryFile } from '../storage/libraryFiles'

export type ArtifactFormat = 'md' | 'txt' | 'json' | 'csv'

const mimeByFormat: Record<ArtifactFormat, string> = {
  md: 'text/markdown;charset=utf-8',
  txt: 'text/plain;charset=utf-8',
  json: 'application/json;charset=utf-8',
  csv: 'text/csv;charset=utf-8',
}

export const safeArtifactName = (name: string, format: ArtifactFormat) => {
  const cleaned = name.trim().replace(/[\\/:*?"<>|]+/gu, '_').replace(/\s+/gu, ' ').slice(0, 120) || 'Veyr 文件'
  return cleaned.toLowerCase().endsWith(`.${format}`) ? cleaned : `${cleaned}.${format}`
}

export const downloadTextArtifact = (name: string, format: ArtifactFormat, content: string) => {
  const fileName = safeArtifactName(name, format)
  const blob = new Blob([content], { type: mimeByFormat[format] })
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = fileName
  document.body.appendChild(link)
  link.click()
  link.remove()
  URL.revokeObjectURL(url)
  return fileName
}

export const saveTextArtifactToLibrary = async (name: string, format: ArtifactFormat, content: string) => {
  const fileName = safeArtifactName(name, format)
  const file = new File([content], fileName, { type: mimeByFormat[format] })
  return await uploadLibraryFile(file)
}

export const chatTranscriptMarkdown = (title: string, messages: Array<{ role: string; content: string; createdAt?: string }>) => {
  const lines = [`# ${title}`, '']
  for (const message of messages) {
    const who = message.role === 'assistant' ? 'Veyr' : message.role === 'user' ? '咪咪' : message.role
    lines.push(`## ${who}${message.createdAt ? ` · ${new Date(message.createdAt).toLocaleString()}` : ''}`)
    lines.push('', message.content.trim() || '（空消息）', '')
  }
  return lines.join('\n')
}
