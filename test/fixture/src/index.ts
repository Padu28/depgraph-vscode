import { startServer } from './api/server';
import { logger } from './utils/logger';
startServer(3000);
logger.info('started');
