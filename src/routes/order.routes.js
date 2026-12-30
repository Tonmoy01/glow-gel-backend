import { Router } from 'express';
import {
  getOrder,
  getOrders,
  patchOrderStatus,
  removeOrder,
  submitOrder,
} from '../controllers/order.controller.js';
import { authenticate, requireAdmin } from '../middleware/auth.middleware.js';
import { publicOrderRateLimiter } from '../middleware/rateLimit.middleware.js';
import { validate } from '../middleware/validate.middleware.js';
import {
  createOrderSchema,
  orderIdParamSchema,
  orderListQuerySchema,
  updateOrderStatusSchema,
} from '../validators/order.validator.js';

const router = Router();

router.post('/', publicOrderRateLimiter, validate({ body: createOrderSchema }), submitOrder);
router.get('/', authenticate, requireAdmin, validate({ query: orderListQuerySchema }), getOrders);
router.get('/:id', authenticate, requireAdmin, validate({ params: orderIdParamSchema }), getOrder);
router.patch('/:id/status', authenticate, requireAdmin, validate({ params: orderIdParamSchema, body: updateOrderStatusSchema }), patchOrderStatus);
router.delete('/:id', authenticate, requireAdmin, validate({ params: orderIdParamSchema }), removeOrder);

export default router;
