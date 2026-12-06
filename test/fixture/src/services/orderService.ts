import { UserService } from './userService';
import { Order } from '../models/order';
import { db } from '../utils/db';
export class OrderService { list(): Order[] { new UserService(); return db.all('orders'); } }
