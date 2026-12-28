import httpStatus from 'http-status'
import config from '../app/config'
import { AppError } from '../app/errors/AppError'
import type {
  IAiChatInput,
  IAiChatResult,
  IAiPublicChatInput,
  IAiPublicChatResult,
  IAiSource,
  IAiTranscribeInput,
  IAiTranscribeResult,
} from './ai.interface'
import { buildSystemPrompt, STT_SYSTEM_PROMPT, stripEmojis } from './ai.prompt'
import { buildPublicContextPrompt, resolveDirectPublicAnswer } from './ai.public'
import { executeReadOnlyGetTool, GEMINI_FUNCTION_DECLARATIONS } from './ai.tools'

const MAX_TOOL_ROUNDS = 4

type GeminiPart =
  | { text: string }
  | { inlineData: { mimeType: string; data: string } }
  | { functionCall: { name: string; args?: Record<string, unknown> } }
  | { functionResponse: { name: string; response: Record<string, unknown> } }

type GeminiContent = {
  role: 'user' | 'model'
  parts: GeminiPart[]
}

const getApiKey = (): string => {
  const key = config.gemini.apiKey
  if (!key) {
    throw new AppError(
      httpStatus.SERVICE_UNAVAILABLE,
      'Ledgerly AI is not configured on the server yet. Add GEMINI_API_KEY to the backend .env file.',
      'AI_NOT_CONFIGURED',
    )
  }
  return key
}

const callGemini = async (
  apiKey: string,
  payload: Record<string, unknown>,
  preferredModels: readonly string[] = config.gemini.models,
): Promise<GeminiPart[]> => {
  let lastError = 'Could not reach Gemini API'

  for (const model of preferredModels) {
    try {
      const res = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(apiKey)}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
          signal: AbortSignal.timeout(15_000),
        },
      )

      if (!res.ok) {
        const errBody = (await res.json().catch(() => ({}))) as { error?: { message?: string } }
        lastError = errBody?.error?.message || `Gemini HTTP ${res.status}`
        // Retry next model on rate limits, overloaded servers, or unavailable alias
        if ([404, 429, 500, 502, 503, 504].includes(res.status)) {
          continue
        }
        throw new AppError(httpStatus.BAD_GATEWAY, lastError, 'AI_GATEWAY_ERROR')
      }

      const data = (await res.json()) as {
        candidates?: { content?: { parts?: GeminiPart[] } }[]
      }
      const parts = data.candidates?.[0]?.content?.parts
      if (Array.isArray(parts) && parts.length > 0) {
        return parts
      }
      lastError = 'Gemini returned an empty response'
    } catch (err) {
      if (err instanceof AppError) throw err
      lastError = err instanceof Error ? err.message : 'Network error calling Gemini'
    }
  }

  throw new AppError(httpStatus.BAD_GATEWAY, lastError, 'AI_GATEWAY_ERROR')
}

const buildContents = (history: IAiChatInput['history'], message: string): GeminiContent[] => {
  const contents: GeminiContent[] = []

  for (const item of history) {
    const text = item.content.trim()
    if (!text) continue
    const last = contents[contents.length - 1]
    if (last && last.role === item.role && 'text' in last.parts[0]) {
      last.parts[0].text += `\n${text}`
    } else {
      contents.push({ role: item.role, parts: [{ text }] })
    }
  }

  const last = contents[contents.length - 1]
  if (last && last.role === 'user' && 'text' in last.parts[0]) {
    last.parts[0].text += `\n${message.trim()}`
  } else {
    contents.push({ role: 'user', parts: [{ text: message.trim() }] })
  }

  while (contents.length > 0 && contents[0].role !== 'user') {
    contents.shift()
  }

  return contents
}

const chat = async (input: IAiChatInput, merchantRole: string): Promise<IAiChatResult> => {
  const apiKey = getApiKey()
  const systemInstruction = buildSystemPrompt(merchantRole)
  const contents = buildContents(input.history, input.message)
  const sourceMap = new Map<string, IAiSource>()

  for (let round = 0; round < MAX_TOOL_ROUNDS; round += 1) {
    const parts = await callGemini(apiKey, {
      system_instruction: { parts: [{ text: systemInstruction }] },
      contents,
      tools: [{ functionDeclarations: GEMINI_FUNCTION_DECLARATIONS }],
      generationConfig: {
        temperature: 0.25,
        maxOutputTokens: 1024,
      },
    })

    const functionCalls = parts.filter(
      (p): p is { functionCall: { name: string; args?: Record<string, unknown> } } =>
        'functionCall' in p && Boolean(p.functionCall?.name),
    )

    if (functionCalls.length === 0) {
      const replyRaw = parts
        .filter((p): p is { text: string } => 'text' in p && typeof p.text === 'string')
        .map(p => p.text)
        .join('\n')
        .trim()

      const reply = stripEmojis(replyRaw) || 'I could not find an answer for that right now. Please try asking in another way.'
      return {
        reply,
        sources: [...sourceMap.values()],
      }
    }

    // Record the model's functionCall turn before sending functionResponse parts
    contents.push({ role: 'model', parts })

    const responseParts: GeminiPart[] = []
    for (const call of functionCalls) {
      try {
        const result = await executeReadOnlyGetTool(
          call.functionCall.name,
          call.functionCall.args ?? {},
          input.forwardedHeaders,
        )
        const sourceKey = `${result.source.endpoint}::${result.source.href}`
        if (!sourceMap.has(sourceKey)) {
          sourceMap.set(sourceKey, result.source)
        }
        responseParts.push({
          functionResponse: {
            name: call.functionCall.name,
            response: result.response,
          },
        })
      } catch (err) {
        responseParts.push({
          functionResponse: {
            name: call.functionCall.name,
            response: {
              ok: false,
              message: err instanceof Error ? err.message : 'Invalid tool request',
            },
          },
        })
      }
    }

    contents.push({ role: 'user', parts: responseParts })
  }

  return {
    reply: 'I checked too many records at once. Try asking a more specific question.',
    sources: [...sourceMap.values()],
  }
}

const transcribe = async (input: IAiTranscribeInput): Promise<IAiTranscribeResult> => {
  const apiKey = getApiKey()
  const baseMime = input.mimeType.split(';')[0].trim()

  const parts = await callGemini(
    apiKey,
    {
      system_instruction: { parts: [{ text: STT_SYSTEM_PROMPT }] },
      contents: [
        {
          role: 'user',
          parts: [
            { inlineData: { mimeType: baseMime, data: input.audioBase64 } },
            { text: 'Transcribe this audio clearly.' },
          ],
        },
      ],
      generationConfig: {
        temperature: 0.0,
        maxOutputTokens: 512,
      },
    },
    ['gemini-2.5-flash-lite', 'gemini-2.5-flash', 'gemini-2.0-flash', 'gemini-flash-latest'],
  )

  const textRaw = parts
    .filter((p): p is { text: string } => 'text' in p && typeof p.text === 'string')
    .map(p => p.text)
    .join(' ')
    .trim()

  return {
    text: stripEmojis(textRaw),
  }
}

const publicChat = async (input: IAiPublicChatInput): Promise<IAiPublicChatResult> => {
  // Tier 0: answer starter prompts & exact high-confidence FAQ matches with 0 Gemini tokens.
  const directReply = resolveDirectPublicAnswer(input.message, input.faqId)
  if (directReply) {
    return {
      reply: stripEmojis(directReply),
      mode: 'direct',
    }
  }

  // Tier 1: topic-sliced plain-text FAQ context, zero tool declarations, strict output cap.
  const apiKey = getApiKey()
  const systemInstruction = buildPublicContextPrompt(input.message)
  const contents = buildContents(input.history.slice(-4), input.message)

  const parts = await callGemini(
    apiKey,
    {
      system_instruction: { parts: [{ text: systemInstruction }] },
      contents,
      generationConfig: {
        temperature: 0.15,
        maxOutputTokens: 260,
      },
    },
    ['gemini-2.5-flash-lite', 'gemini-flash-lite-latest', 'gemini-2.5-flash'],
  )

  const replyRaw = parts
    .filter((p): p is { text: string } => 'text' in p && typeof p.text === 'string')
    .map(p => p.text)
    .join('\n')
    .trim()

  const reply =
    stripEmojis(replyRaw) ||
    'I can help with general questions about Ledgerly plans, pricing, invoices, and Stripe payments. Please try asking in another way.'

  return {
    reply,
    mode: 'ai',
  }
}

export const LedgerlyAiService = {
  chat,
  publicChat,
  transcribe,
}
