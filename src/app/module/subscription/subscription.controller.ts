import { Request, Response } from 'express'
import httpStatus from 'http-status'
import { AppError } from '../../errors/AppError'
import { catchAsync } from '../../utils/catchAsync'
import { sendResponse } from '../../utils/sendResponse'
import { SubscriptionService } from './subscription.service'

export const SubscriptionController = {}
