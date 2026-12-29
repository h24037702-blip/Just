export const splitEmbeddedThinkTags = (text: string): { content: string; reasoning: string } => {
  const thoughts: string[] = []
  const content = text.replace(/(```[\s\S]*?(?:```|$)|`[^`\r\n]*`)|<think>([\s\S]*?)(?:<\/think>|$)/giu, (whole, code: string | undefined, thought: string | undefined) => {
    if (code !== undefined) return whole
    if (thought !== undefined) thoughts.push(thought)
    return ''
  })
  return { content, reasoning: thoughts.join('\n\n') }
}
export const stripEmbeddedThinkTags = (text: string): string => splitEmbeddedThinkTags(text).content
