import { Router } from 'express'
import httpStatus from 'http-status'
import { auth } from '../../middleware/checkAuth'
import { checkRole } from '../../middleware/checkRole'
import { checkTenant } from '../../middleware/checkTenant'
import { catchAsync } from '../../utils/catchAsync'
import { sendResponse } from '../../utils/sendResponse'
import { NotificationService } from './notification.service'

const router = Router()
router.use(auth(), checkTenant, checkRole('OWNER', 'ADMIN'))

router.get(
  '/',
  catchAsync(async (req, res) => {
    const data = await NotificationService.getDashboardAlerts(req.tenant!.merchantId, req.tenant!.role)
    sendResponse(res, {
      statusCode: httpStatus.OK,
      success: true,
      message: 'Notifications retrieved successfully',
      data,
    })
  }),
)

export const NotificationRoutes = router
