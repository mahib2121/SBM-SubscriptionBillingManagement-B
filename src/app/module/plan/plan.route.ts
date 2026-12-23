import { Router } from "express";
import { auth } from "../../middleware/checkAuth";
import { checkTenant } from "../../middleware/checkTenant";
import { checkRole } from "../../middleware/checkRole";
import { validateRequest } from "../../middleware/validateRequest";
import { PlanController } from "./plan.controller";
import { PlanValidation } from "./plan.validation";

const router = Router();
router.use(auth(), checkTenant);
router.get(
  "/",
  validateRequest({ query: PlanValidation.list }),
  PlanController.list,
);
router.post(
  "/",
  checkRole("OWNER", "ADMIN"),
  validateRequest(PlanValidation.create),
  PlanController.create,
);
router.post(
  "/:id/archive",
  checkRole("OWNER", "ADMIN"),
  validateRequest({ params: PlanValidation.id }),
  PlanController.archive,
);
router.get(
  "/:id",
  validateRequest({ params: PlanValidation.id }),
  PlanController.get,
);
router.patch(
  "/:id",
  checkRole("OWNER", "ADMIN"),
  validateRequest({ params: PlanValidation.id, body: PlanValidation.update }),
  PlanController.update,
);
export const PlanRoutes = router;
