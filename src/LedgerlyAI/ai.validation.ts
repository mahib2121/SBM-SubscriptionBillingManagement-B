import { z } from 'zod'

const historyMessageSchema = z.object({
  role: z.enum(['user', 'model']),
  content: z.string().trim().min(1).max(4000),
})

const ALLOWED_AUDIO_MIME_TYPES = [
  'audio/webm',
  'audio/webm;codecs=opus',
  'audio/ogg',
  'audio/ogg;codecs=opus',
  'audio/mp4',
  'audio/mpeg',
  'audio/wav',
  'audio/x-wav',
  'audio/aac',
] as const

const publicHistoryMessageSchema = z.object({
  role: z.enum(['user', 'model']),
  content: z.string().trim().min(1).max(400),
})

export const AiValidation = {
  chat: z
    .object({
      message: z.string().trim().min(1, 'Message cannot be empty').max(2000),
      history: z.array(historyMessageSchema).max(12).default([]),
    })
    .strict(),
  publicChat: z
    .object({
      message: z.string().trim().min(1, 'Message cannot be empty').max(500),
      history: z.array(publicHistoryMessageSchema).max(4).default([]),
      faqId: z.string().trim().min(1).max(60).optional(),
    })
    .strict(),
  transcribe: z
    .object({
      audioBase64: z
        .string()
        .trim()
        .min(16, 'Audio payload is empty')
        .max(6_000_000, 'Audio recording is too large'),
      mimeType: z
        .string()
        .trim()
        .transform(v => v.toLowerCase())
        .refine(
          v => {
            const base = v.split(';')[0].trim()
            return (
              (ALLOWED_AUDIO_MIME_TYPES as readonly string[]).includes(v) ||
              (ALLOWED_AUDIO_MIME_TYPES as readonly string[]).includes(base)
            )
          },
          'Unsupported audio format',
        ),
    })
    .strict(),
}
