import type { ChatMessage } from '../types'
import { parseAssistantInlineDirectives } from './inlineUiDirectives'
import {
  parseVeyrAffectReply,
  releaseLegacyContinuityForcedGuilt,
  shouldBlockVeyrCalmResolution,
} from './affectEngine'
import {
  detectVeyrResponsePatterns,
  transitionVeyrResponsePatternState,
} from './responsePatternState'
import { detectVeyrContinuityDrift } from './continuityGuard'

export type DetachedAssistantPostprocessInput = {
  assistantText: string
  userText: string
  previousAssistant?: ChatMessage | null
}

export type DetachedAssistantPostprocessResult = {
  visibleText: string
  metaPatch: NonNullable<ChatMessage['meta']>
}

export const postprocessDetachedAssistant = ({
  assistantText,
  userText,
  previousAssistant,
}: DetachedAssistantPostprocessInput): DetachedAssistantPostprocessResult => {
  const inline = parseAssistantInlineDirectives(assistantText)
  let visibleText = inline.visibleText

  const previousDrift = previousAssistant?.meta?.continuityDrift
  const previousAffect = releaseLegacyContinuityForcedGuilt(
    previousAssistant?.meta?.affectState,
    previousAssistant?.meta?.affectDiagnostic,
  )
  const previousPatternState = previousAssistant?.meta?.responsePatternState
  const responsePatternActive = Object.values(previousPatternState?.scores ?? {})
    .some((score) => Number(score) > 0)

  const continuityDrift = detectVeyrContinuityDrift({
    userText,
    assistantText: visibleText,
  })
  const calmResolutionBlocked = shouldBlockVeyrCalmResolution(
    userText,
    Boolean(previousDrift),
    responsePatternActive,
  )

  const affect = parseVeyrAffectReply(
    visibleText,
    previousAffect,
    {
      blockCalmResolution: calmResolutionBlocked,
    },
  )
  visibleText = affect.visibleText

  const responsePatterns = detectVeyrResponsePatterns({
    assistantText: visibleText,
    continuityDrift,
  })
  const responsePatternState = transitionVeyrResponsePatternState(
    previousPatternState,
    responsePatterns,
  )

  return {
    visibleText,
    metaPatch: {
      ...(inline.directives.length > 0
        ? { inlineDirectives: inline.directives.map((directive) => ({ ...directive })) }
        : {}),
      ...(continuityDrift ? { continuityDrift } : {}),
      affectState: affect.snapshot,
      affectDiagnostic: affect.diagnostic,
      responsePatternState,
    },
  }
}
