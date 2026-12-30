import { prisma } from '../config/database.js';
import { ApiError } from '../utils/ApiError.js';
import { assertValidStatusTransition } from '../validators/order.validator.js';

export function formatDhakaDate(date = new Date()) {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Dhaka',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(date);
  const values = Object.fromEntries(parts.map((part) => [part.type, part.value]));
  return `${values.year}${values.month}${values.day}`;
}

async function createOrderRecord(data) {
  return prisma.$transaction(async (tx) => {
    const compactDate = formatDhakaDate();
    const prefix = `GG-${compactDate.slice(0, 4)}${compactDate.slice(4, 6)}${compactDate.slice(6, 8)}-`;
    const latest = await tx.order.findFirst({
      where: { orderNumber: { startsWith: prefix } },
      orderBy: { orderNumber: 'desc' },
      select: { orderNumber: true },
    });
    const latestSequence = latest ? Number.parseInt(latest.orderNumber.slice(-4), 10) : 0;
    const sequence = Number.isFinite(latestSequence) ? latestSequence + 1 : 1;
    const orderNumber = `${prefix}${String(sequence).padStart(4, '0')}`;

    return tx.order.create({
      data: {
        orderNumber,
        customerName: data.name,
        customerPhone: data.phone,
        customerAddress: data.address,
        productName: 'Glowing Gel',
        productSize: '70 ml',
        quantity: 1,
        unitPrice: 890,
        deliveryCharge: 0,
        totalAmount: 890,
        paymentMethod: 'COD',
        status: 'PENDING',
      },
    });
  }, { isolationLevel: 'Serializable', maxWait: 5000, timeout: 10000 });
}

export async function createOrder(data) {
  for (let attempt = 0; attempt < 5; attempt += 1) {
    try {
      return await createOrderRecord(data);
    } catch (error) {
      if (error?.code === 'P2002' && attempt < 4) continue;
      throw error;
    }
  }
  throw new ApiError(409, 'Unable to generate a unique order number. Please try again.');
}

export async function listOrders({ search, status, dateFrom, dateTo, page, pageSize }) {
  const where = {};
  if (status !== 'all') where.status = status;
  if (search) {
    where.OR = [
      { customerName: { contains: search, mode: 'insensitive' } },
      { customerPhone: { contains: search } },
      { orderNumber: { contains: search, mode: 'insensitive' } },
    ];
  }
  if (dateFrom || dateTo) {
    where.createdAt = {};
    if (dateFrom) where.createdAt.gte = new Date(`${dateFrom}T00:00:00.000Z`);
    if (dateTo) where.createdAt.lte = new Date(`${dateTo}T23:59:59.999Z`);
  }

  const [orders, total] = await Promise.all([
    prisma.order.findMany({
      where,
      orderBy: { createdAt: 'desc' },
      skip: (page - 1) * pageSize,
      take: pageSize,
    }),
    prisma.order.count({ where }),
  ]);

  return {
    orders,
    pagination: {
      page,
      pageSize,
      total,
      totalPages: Math.max(1, Math.ceil(total / pageSize)),
    },
  };
}

export async function getOrderById(id) {
  const order = await prisma.order.findUnique({ where: { id } });
  if (!order) throw new ApiError(404, 'Order not found');
  return order;
}

export async function updateOrderStatus(id, status) {
  const order = await prisma.order.findUnique({ where: { id } });
  if (!order) throw new ApiError(404, 'Order not found');
  assertValidStatusTransition(order.status, status);
  return prisma.order.update({ where: { id }, data: { status } });
}

export async function deleteOrder(id) {
  const order = await prisma.order.findUnique({ where: { id }, select: { id: true } });
  if (!order) throw new ApiError(404, 'Order not found');
  await prisma.order.delete({ where: { id } });
  return { deleted: true, id };
}

export async function getDashboardStats() {
  const dhakaDate = formatDhakaDate();
  const todayStart = new Date(`${dhakaDate.slice(0, 4)}-${dhakaDate.slice(4, 6)}-${dhakaDate.slice(6, 8)}T00:00:00.000+06:00`);
  const tomorrowStart = new Date(todayStart);
  tomorrowStart.setUTCDate(tomorrowStart.getUTCDate() + 1);

  const result = await prisma.$queryRaw`
    SELECT
      COUNT(*)::int AS "totalOrders",
      COUNT(*) FILTER (WHERE status = 'PENDING')::int AS "pendingOrders",
      COUNT(*) FILTER (WHERE status = 'CONFIRMED')::int AS "confirmedOrders",
      COUNT(*) FILTER (WHERE status = 'PROCESSING')::int AS "processingOrders",
      COUNT(*) FILTER (WHERE status = 'SHIPPED')::int AS "shippedOrders",
      COUNT(*) FILTER (WHERE status = 'DELIVERED')::int AS "deliveredOrders",
      COUNT(*) FILTER (WHERE status = 'CANCELLED')::int AS "cancelledOrders",
      COALESCE(SUM(total_amount) FILTER (WHERE status = 'DELIVERED'), 0)::int AS "totalSales",
      COUNT(*) FILTER (WHERE created_at >= ${todayStart} AND created_at < ${tomorrowStart})::int AS "todaysOrders",
      COALESCE(SUM(total_amount) FILTER (
        WHERE status = 'DELIVERED' AND created_at >= ${todayStart} AND created_at < ${tomorrowStart}
      ), 0)::int AS "todaysSales"
    FROM orders
  `;

  return result[0] ?? {
    totalOrders: 0, pendingOrders: 0, confirmedOrders: 0, processingOrders: 0,
    shippedOrders: 0, deliveredOrders: 0, cancelledOrders: 0, totalSales: 0,
    todaysOrders: 0, todaysSales: 0,
  };
}
