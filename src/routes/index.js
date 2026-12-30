import { Router } from 'express';
import { getApiRoot } from '../controllers/health.controller.js';
import authRoutes from './auth.routes.js';
import healthRoutes from './health.routes.js';
import orderRoutes from './order.routes.js';
import dashboardRoutes from './dashboard.routes.js';

const router = Router();

router.get('/', getApiRoot);
router.use('/health', healthRoutes);
router.use('/auth', authRoutes);
router.use('/orders', orderRoutes);
router.use('/dashboard', dashboardRoutes);

export default router;
