export interface IAiChatMessage {
  role: 'user' | 'model'
  content: string
}

export interface IAiSource {
  label: string
  endpoint: string
  href: string
  status?: number
}

export interface IAiChatInput {
  message: string
  history: IAiChatMessage[]
  forwardedHeaders: {
    authorization?: string
    cookie?: string
    merchantId: string
  }
}

export interface IAiChatResult {
  reply: string
  sources: IAiSource[]
}

export interface IAiPublicChatInput {
  message: string
  history: IAiChatMessage[]
  faqId?: string
}

export interface IAiPublicChatResult {
  reply: string
  mode: 'direct' | 'ai'
}

export interface IAiTranscribeInput {
  audioBase64: string
  mimeType: string
}

export interface IAiTranscribeResult {
  text: string
}

export interface IReadOnlyToolSpec {
  name: string
  description: string
  label: string
  /** Relative GET path template under /api/v1, e.g. `/invoices` or `/invoices/:id` */
  pathTemplate: string
  /** Frontend dashboard route template for Source reference footer */
  hrefTemplate: string
  /** Gemini OpenAPI-subset JSON Schema for parameters */
  parameters: {
    type: 'OBJECT'
    properties: Record<string, Record<string, unknown>>
    required?: string[]
  }
  /** Optional path parameter keys substituted from args */
  pathParams?: string[]
  /** Optional query parameter keys forwarded to GET request */
  queryParams?: string[]
}
