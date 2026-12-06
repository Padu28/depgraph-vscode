// Circular: userService -> orderService -> userService
import { OrderService } from './orderService';
import { User } from '../models/user';
import { db } from '../utils/db';
export class UserService { get(id: string): User { void OrderService; return db.find('users', id); } }
