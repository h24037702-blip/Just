const PROVENANCE_CUES = /(?:来源|根据|来自|记录|原文|前文|当时|后来|此前|由.{0,12}(?:提出|确认|说明|判断))/gu
const CORRECTION_CUES = /(?:更正|纠正|改为|以.{0,16}为准|前面.{0,10}(?:错|误)|后来确认|旧判断|不再|撤回)/gu
const ATTRIBUTION_CUES = /(?:咪咪|Veyr|维尔|我|我们|他说|她说|他们说|用户|模型|助手|K|H)/gu
const QUALIFIER_CUES = /(?:仅|只|必须|默认|除非|同时|仍然|尤其|因为|所以|导致|为了|不能|不得|需要|前提|条件|范围|边界)/gu

const countMatches = (value: string, pattern: RegExp) => [...value.matchAll(pattern)].length

export const informationCoverageScore = (value: string) => {
  const uniqueClauses = new Set(
    value
      .split(/[。！？；;\n]/u)
      .map((part) => part.trim())
      .filter((part) => part.length >= 4),
  ).size
  const concreteTokens = new Set(value.match(/[\p{L}\p{N}_-]{2,}/gu) ?? []).size
  return uniqueClauses * 14
    + Math.min(concreteTokens, 40)
    + countMatches(value, PROVENANCE_CUES) * 10
    + countMatches(value, CORRECTION_CUES) * 16
    + countMatches(value, ATTRIBUTION_CUES) * 8
    + countMatches(value, QUALIFIER_CUES) * 6
}

export const pickInformationRepresentative = (items: string[]) =>
  [...items].sort((left, right) => {
    const scoreDelta = informationCoverageScore(right) - informationCoverageScore(left)
    if (scoreDelta !== 0) return scoreDelta
    const lengthDelta = right.length - left.length
    if (lengthDelta !== 0) return lengthDelta
    return left.localeCompare(right)
  })[0]
