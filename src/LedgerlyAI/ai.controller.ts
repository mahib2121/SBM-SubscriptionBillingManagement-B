import type { Request, Response } from 'express'
import httpStatus from 'http-status'
import { catchAsync } from '../app/utils/catchAsync'
import { sendResponse } from '../app/utils/sendResponse'
import { LedgerlyAiService } from './ai.service'

const chat = catchAsync(async (req: Request, res: Response) => {
  const result = await LedgerlyAiService.chat(
    {
      message: req.body.message,
      history: req.body.history ?? [],
      forwardedHeaders: {
        authorization: req.get('authorization') ?? undefined,
        cookie: req.get('cookie') ?? undefined,
        merchantId: req.tenant!.merchantId,
      },
    },
    req.tenant!.role,
  )

  sendResponse(res, {
    statusCode: httpStatus.OK,
    success: true,
    message: 'AI response generated successfully',
    data: result,
  })
})

const publicChat = catchAsync(async (req: Request, res: Response) => {
  const result = await LedgerlyAiService.publicChat({
    message: req.body.message,
    history: req.body.history ?? [],
    faqId: req.body.faqId,
  })

  sendResponse(res, {
    statusCode: httpStatus.OK,
    success: true,
    message: 'Public AI response generated successfully',
    data: result,
  })
})

const transcribe = catchAsync(async (req: Request, res: Response) => {
  const result = await LedgerlyAiService.transcribe({
    audioBase64: req.body.audioBase64,
    mimeType: req.body.mimeType,
  })

  sendResponse(res, {
    statusCode: httpStatus.OK,
    success: true,
    message: 'Audio transcribed successfully',
    data: result,
  })
})

export const LedgerlyAiController = {
  chat,
  publicChat,
  transcribe,
}
