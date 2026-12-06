import { OrderService } from '../services/orderService';
import type { Order } from '../models/order';
export const ordersRouter = { list: (): Order[] => new OrderService().list() };
