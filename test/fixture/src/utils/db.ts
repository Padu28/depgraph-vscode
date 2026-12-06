import { logger } from './logger';
import { config } from './config';
export const db = { all: (t: string) => { logger.info(t, config); return []; }, find: (t: string, id: string) => ({ id, name: t }) as any };
