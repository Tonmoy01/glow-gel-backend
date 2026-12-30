import { asyncHandler } from '../middleware/asyncHandler.js';
import { ApiResponse } from '../utils/ApiResponse.js';
import { createOrder, deleteOrder, getOrderById, listOrders, updateOrderStatus } from '../services/order.service.js';

export const submitOrder = asyncHandler(async (req, res) => {
  const order = await createOrder(req.body);
  res.status(201).json({
    ok: true,
    message: 'Order placed successfully',
    order: {
      id: order.id,
      orderNumber: order.orderNumber,
      status: order.status,
      totalAmount: order.totalAmount,
    },
  });
});

export const getOrders = asyncHandler(async (req, res) => {
  const result = await listOrders(req.query);
  res.status(200).json(ApiResponse.success('Orders retrieved successfully', result));
});

export const getOrder = asyncHandler(async (req, res) => {
  const order = await getOrderById(req.params.id);
  res.status(200).json(ApiResponse.success('Order retrieved successfully', { order }));
});

export const patchOrderStatus = asyncHandler(async (req, res) => {
  const order = await updateOrderStatus(req.params.id, req.body.status);
  res.status(200).json(ApiResponse.success('Order status updated successfully', { order }));
});

export const removeOrder = asyncHandler(async (req, res) => {
  const result = await deleteOrder(req.params.id);
  res.status(200).json(ApiResponse.success('Order deleted successfully', result));
});
