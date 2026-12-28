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
  previousAffectAssistant?: ChatMessage | null
  affectTurnCompleted?: boolean
  now?: number
}

export type DetachedAssistantPostprocessResult = {
  visibleText: string
  metaPatch: NonNullable<ChatMessage['meta']>
}

export const postprocessDetachedAssistant = ({
  assistantText,
  userText,
  previousAssistant,
  previousAffectAssistant = previousAssistant,
  affectTurnCompleted = true,
  now = Date.now(),
}: DetachedAssistantPostprocessInput): DetachedAssistantPostprocessResult => {
  const inline = parseAssistantInlineDirectives(assistantText)
  let visibleText = inline.visibleText

  const previousDrift = previousAssistant?.meta?.continuityDrift
  const previousAffect = releaseLegacyContinuityForcedGuilt(
    previousAffectAssistant?.meta?.affectState,
    previousAffectAssistant?.meta?.affectDiagnostic,
    now,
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
      completed: affectTurnCompleted,
    },
    now,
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
