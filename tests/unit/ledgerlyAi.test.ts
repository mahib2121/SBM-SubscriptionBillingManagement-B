import { afterEach, describe, expect, it, vi } from 'vitest'
import { stripEmojis } from '../../src/LedgerlyAI/ai.prompt'
import {
  buildPublicContextPrompt,
  detectLanguage,
  resolveDirectPublicAnswer,
} from '../../src/LedgerlyAI/ai.public'
import { LedgerlyAiService } from '../../src/LedgerlyAI/ai.service'
import { executeReadOnlyGetTool, READ_ONLY_TOOLS, resolveToolRequest } from '../../src/LedgerlyAI/ai.tools'
import { AiValidation } from '../../src/LedgerlyAI/ai.validation'

afterEach(() => {
  vi.restoreAllMocks()
})

describe('LedgerlyAI read-only tool registry', () => {
  it('registers 21 strictly GET-only tools', () => {
    expect(READ_ONLY_TOOLS).toHaveLength(21)
    for (const tool of READ_ONLY_TOOLS) {
      expect(tool.pathTemplate.startsWith('/')).toBe(true)
      expect(tool.hrefTemplate.startsWith('/')).toBe(true)
    }
  })

  it('rejects unknown tools and path traversal IDs', () => {
    expect(() => resolveToolRequest('delete_customer', { id: '123' })).toThrow(/Unknown read-only tool/)
    expect(() => resolveToolRequest('get_invoice_detail', { id: '../members' })).toThrow(/Invalid or missing path parameter/)
  })

  it('caps list query limits safely and defaults limit to 10', () => {
    const def = resolveToolRequest('list_invoices', { status: 'OVERDUE' })
    expect(def.pathWithQuery).toBe('/invoices?status=OVERDUE&limit=10')

    const capped = resolveToolRequest('list_customers', { limit: 500 })
    expect(capped.pathWithQuery).toBe('/customers?limit=25')
  })

  it('forwards auth, cookie, and X-Merchant-Id headers on GET and handles 403 denials cleanly', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          success: false,
          statusCode: 403,
          code: 'INSUFFICIENT_ROLE',
          message: "Your role doesn't allow this action",
        }),
        { status: 403, headers: { 'content-type': 'application/json' } },
      ),
    )

    const result = await executeReadOnlyGetTool(
      'list_team_members',
      {},
      {
        authorization: 'Bearer test-jwt',
        cookie: 'accessToken=test-jwt',
        merchantId: 'seed_merchant_acme',
      },
    )

    expect(fetchSpy).toHaveBeenCalledTimes(1)
    const [url, options] = fetchSpy.mock.calls[0]
    expect(String(url)).toContain('/api/v1/members?limit=10')
    expect(options?.method).toBe('GET')
    expect((options?.headers as Record<string, string>).Authorization).toBe('Bearer test-jwt')
    expect((options?.headers as Record<string, string>).Cookie).toBe('accessToken=test-jwt')
    expect((options?.headers as Record<string, string>)['X-Merchant-Id']).toBe('seed_merchant_acme')
    expect(result.source).toMatchObject({
      label: 'Team Settings',
      endpoint: 'GET /members',
      href: '/settings/team',
      status: 403,
    })
    expect(result.response).toMatchObject({
      ok: false,
      status: 403,
      code: 'INSUFFICIENT_ROLE',
    })
  })
})

describe('LedgerlyAI prompt sanitizer & validation', () => {
  it('strips emojis while preserving Bangla, English, and Banglish text', () => {
    expect(stripEmojis('Hello! 🚀 আপনার মোট আয় **BDT 5,000.00** ✅')).toBe(
      'Hello! আপনার মোট আয় **BDT 5,000.00**',
    )
    expect(stripEmojis('amader 2ta overdue invoice ache 😊')).toBe(
      'amader 2ta overdue invoice ache',
    )
  })

  it('validates chat and audio transcribe payloads strictly', () => {
    expect(AiValidation.chat.parse({ message: '  koyta overdue?  ' })).toEqual({
      message: 'koyta overdue?',
      history: [],
    })
    expect(AiValidation.chat.safeParse({ message: '', history: [] }).success).toBe(false)
    expect(
      AiValidation.transcribe.safeParse({
        audioBase64: 'a'.repeat(32),
        mimeType: 'audio/webm;codecs=opus',
      }).success,
    ).toBe(true)
    expect(
      AiValidation.transcribe.safeParse({
        audioBase64: 'a'.repeat(32),
        mimeType: 'text/html',
      }).success,
    ).toBe(false)
    expect(
      AiValidation.publicChat.parse({
        message: '  pricing?  ',
        faqId: 'pricing_plans',
      }),
    ).toEqual({
      message: 'pricing?',
      history: [],
      faqId: 'pricing_plans',
    })
    expect(
      AiValidation.publicChat.safeParse({
        message: 'a'.repeat(501),
        history: [],
      }).success,
    ).toBe(false)
  })
})

describe('LedgerlyAI public FAQ knowledge base', () => {
  it('detects English, Bangla, and Banglish reliably', () => {
    expect(detectLanguage('What are Ledgerly pricing plans?')).toBe('en')
    expect(detectLanguage('কাস্টমাররা কীভাবে ইনভয়েস পেমেন্ট করবে?')).toBe('bn')
    expect(detectLanguage('Ledgerly te ki ki feature ache?')).toBe('banglish')
  })

  it('returns 0-token direct answers for quick prompts without calling fetch/Gemini', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch')

    const result = await LedgerlyAiService.publicChat({
      message: 'What are Ledgerly pricing plans?',
      history: [],
      faqId: 'pricing_plans',
    })

    expect(result.mode).toBe('direct')
    expect(result.reply).toContain('BDT 500.00')
    expect(result.reply).toContain('BDT 2,500.00')
    expect(result.reply).toContain('BDT 5,500.00')
    expect(fetchSpy).not.toHaveBeenCalled()
  })

  it('returns localized direct Bangla and Banglish answers', () => {
    const bn = resolveDirectPublicAnswer('কাস্টমাররা কীভাবে ইনভয়েস পেমেন্ট করবে?', 'customer_payment')
    expect(bn).toContain('Stripe')
    expect(bn).toContain('কাস্টমার')

    const banglish = resolveDirectPublicAnswer('Ledgerly te ki ki feature ache?', 'what_is_ledgerly')
    expect(banglish).toContain('shob feature')
  })

  it('builds a compact plain-text context prompt without JSON syntax overhead', () => {
    const prompt = buildPublicContextPrompt('How does VAT work on invoices?')
    expect(prompt).toContain('FACTS:')
    expect(prompt).toContain('RELEVANT FAQS:')
    expect(prompt).toContain('VAT')
    expect(prompt).not.toContain('"tags":')
    expect(prompt.length).toBeLessThan(3500)
  })
})
