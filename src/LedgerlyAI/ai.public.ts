import faqKb from './public-faq-kb.json'

export type SupportedLanguage = 'en' | 'bn' | 'banglish'

interface FaqEntry {
  id: string
  category: string
  tags: string[]
  q: string
  a: string
  direct?: Partial<Record<SupportedLanguage, string>>
}

interface QuickPromptEntry {
  faqId: string
  label: string
  lang: SupportedLanguage
}

interface PublicFaqKb {
  version: string
  coreFacts: string
  quickPrompts: QuickPromptEntry[]
  faqs: FaqEntry[]
}

const KB = faqKb as PublicFaqKb
const FAQ_BY_ID = new Map<string, FaqEntry>(KB.faqs.map(item => [item.id, item]))

const BANGLISH_WORDS = new Set([
  'ki',
  'koto',
  'kivabe',
  'kemon',
  'ache',
  'achen',
  'achhe',
  'hobe',
  'hoy',
  'korbo',
  'korte',
  'korbe',
  'lagbe',
  'parbo',
  'amader',
  'amar',
  'apnar',
  'apnara',
  'taka',
  'dam',
  'mash',
  'mashe',
  'bochor',
  'shob',
  'sob',
  'chai',
  'chaile',
  'na',
  'nai',
  'te',
  'er',
  'jonno',
  'kono',
  'koyta',
])

const STOP_WORDS = new Set([
  'the',
  'is',
  'are',
  'a',
  'an',
  'to',
  'of',
  'in',
  'on',
  'for',
  'and',
  'or',
  'can',
  'i',
  'we',
  'you',
  'do',
  'does',
  'how',
  'what',
  'which',
  'with',
  'it',
  'be',
  'my',
  'me',
  'this',
  'that',
  'about',
  'tell',
])

export const PUBLIC_SYSTEM_PROMPT = `
You are Ledgerly AI on the public Ledgerly landing page.
SCOPE:
- Answer ONLY general questions about Ledgerly (plans, pricing, billing, invoices, Stripe payments, analytics, teams, onboarding) using the FACTS below.
- You have NO access to any user account, database, or tools. You cannot check live invoices/customers or perform actions.
- If the user asks about their private account data or asks to perform an action, reply briefly that this public guide has no account access and link to [Log in](/login) or [Create account](/register).
- Never invent features, prices, discounts, or payment gateways not in FACTS.
LANGUAGE:
- Match the user's exact language and script: English -> English, Bangla (বাংলা) -> Bangla, Banglish (Bengali in Latin letters) -> Banglish.
STYLE:
- Simple, clear, concise (max 4-5 short sentences or compact bullets).
- Start directly with the answer. No filler greetings like "Sure!" or "Certainly!".
- No emojis or pictographs.
`.trim()

const normalize = (text: string): string =>
  text
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim()

export const detectLanguage = (text: string): SupportedLanguage => {
  if (/[\u0980-\u09FF]/.test(text)) {
    return 'bn'
  }
  const tokens = normalize(text).split(' ').filter(Boolean)
  let banglishHits = 0
  for (const token of tokens) {
    if (BANGLISH_WORDS.has(token)) banglishHits += 1
  }
  if (banglishHits >= 2 || (tokens.length <= 4 && banglishHits >= 1)) {
    return 'banglish'
  }
  return 'en'
}

const scoreFaq = (entry: FaqEntry, normalizedQuery: string, queryTokens: Set<string>): number => {
  if (!normalizedQuery) return 0
  let score = 0

  for (const rawTag of entry.tags) {
    const tag = normalize(rawTag)
    if (!tag) continue
    if (normalizedQuery === tag) {
      score += 12
    } else if (tag.includes(' ') && normalizedQuery.includes(tag)) {
      score += 6
    } else if (queryTokens.has(tag)) {
      score += 3
    }
  }

  const questionTokens = normalize(entry.q).split(' ').filter(t => t.length > 2 && !STOP_WORDS.has(t))
  for (const token of questionTokens) {
    if (queryTokens.has(token)) score += 1
  }

  return score
}

export const rankFaqs = (query: string, limit = 4): Array<{ entry: FaqEntry; score: number }> => {
  const normalizedQuery = normalize(query)
  const queryTokens = new Set(
    normalizedQuery.split(' ').filter(t => t.length > 1 && !STOP_WORDS.has(t)),
  )

  return KB.faqs
    .map(entry => ({ entry, score: scoreFaq(entry, normalizedQuery, queryTokens) }))
    .filter(item => item.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, limit)
}

export const resolveDirectPublicAnswer = (
  message: string,
  faqId?: string,
): string | null => {
  const lang = detectLanguage(message)

  // Tier 0a: explicit starter-prompt faqId lookup (0 tokens)
  if (faqId) {
    const entry = FAQ_BY_ID.get(faqId)
    if (entry?.direct) {
      return entry.direct[lang] ?? entry.direct.en ?? entry.a
    }
    if (entry) return entry.a
  }

  // Tier 0b: exact quick-prompt label match (0 tokens)
  const normalized = normalize(message)
  const matchingPrompt = KB.quickPrompts.find(p => normalize(p.label) === normalized)
  if (matchingPrompt) {
    const entry = FAQ_BY_ID.get(matchingPrompt.faqId)
    if (entry?.direct) {
      return entry.direct[matchingPrompt.lang] ?? entry.direct[lang] ?? entry.direct.en ?? entry.a
    }
  }

  // Tier 0c: very high-confidence single-topic hit with pre-authored trilingual reply (0 tokens)
  const ranked = rankFaqs(message, 2)
  const top = ranked[0]
  const runnerUp = ranked[1]
  const isClearWinner =
    top &&
    top.score >= 10 &&
    (!runnerUp || top.score - runnerUp.score >= 5) &&
    top.entry.direct?.[lang]

  if (isClearWinner && top.entry.direct?.[lang]) {
    return top.entry.direct[lang]!
  }

  return null
}

/**
 * Serializes only coreFacts + top N matched FAQs as plain bullet text (no JSON punctuation overhead)
 * so Gemini receives the smallest possible context (~280–420 tokens).
 */
export const buildPublicContextPrompt = (message: string): string => {
  const topFaqs = rankFaqs(message, 4).map(r => r.entry)
  const selected = topFaqs.length > 0 ? topFaqs : KB.faqs.slice(0, 3)

  const faqBullets = selected.map(f => `- Q: ${f.q}\n  A: ${f.a}`).join('\n')

  return `${PUBLIC_SYSTEM_PROMPT}\n\nFACTS:\n${KB.coreFacts}\n\nRELEVANT FAQS:\n${faqBullets}`
}
