import { z } from 'zod';
import { ApiError } from '../utils/ApiError.js';

const BENGALI_DIGITS = '০১২৩৪৫৬৭৮৯';

export function normalizeBdPhone(rawPhone) {
  return String(rawPhone ?? '')
    .replace(/[০-৯]/g, (ch) => String(BENGALI_DIGITS.indexOf(ch)))
    .replace(/[\s-]/g, '')
    .replace(/^(\+?88)/, '');
}

export function isValidBdPhone(phone) {
  return /^01[3-9]\d{8}$/.test(phone);
}

export const createOrderSchema = z.object({
  name: z.string().trim().min(2, 'Name must be at least 2 characters').max(100, 'Name must be at most 100 characters'),
  phone: z.string().transform((value, ctx) => {
    const normalized = normalizeBdPhone(value);
    if (!isValidBdPhone(normalized)) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'Enter a valid Bangladesh mobile number' });
      return z.NEVER;
    }
    return normalized;
  }),
  address: z.string().trim().min(5, 'Address must be at least 5 characters').max(500, 'Address must be at most 500 characters'),
});

export const orderListQuerySchema = z.object({
  search: z.string().trim().max(100).optional().default(''),
  status: z.enum(['PENDING', 'CONFIRMED', 'PROCESSING', 'SHIPPED', 'DELIVERED', 'CANCELLED', 'all']).optional().default('all'),
  dateFrom: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  dateTo: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  page: z.coerce.number().int().min(1).optional().default(1),
  pageSize: z.coerce.number().int().min(1).max(100).optional().default(10),
});

export const orderIdParamSchema = z.object({
  id: z.string().trim().uuid('Invalid order ID'),
});

export const updateOrderStatusSchema = z.object({
  status: z.enum(['PENDING', 'CONFIRMED', 'PROCESSING', 'SHIPPED', 'DELIVERED', 'CANCELLED']),
});

export function assertValidStatusTransition(currentStatus, nextStatus) {
  if (currentStatus === nextStatus) return;
  const allowed = {
    PENDING: ['CONFIRMED', 'CANCELLED'],
    CONFIRMED: ['PROCESSING', 'CANCELLED'],
    PROCESSING: ['SHIPPED', 'CANCELLED'],
    SHIPPED: ['DELIVERED', 'CANCELLED'],
    DELIVERED: [],
    CANCELLED: [],
  };
  if (!allowed[currentStatus]?.includes(nextStatus)) {
    throw new ApiError(409, `Cannot change order status from ${currentStatus} to ${nextStatus}`);
  }
}
