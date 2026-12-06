import { ordersRouter } from './orders';
import { usersRouter } from './users';
import { logger } from '../utils/logger';
export function startServer(port: number) { logger.info(`listening ${port}`, ordersRouter, usersRouter); }
