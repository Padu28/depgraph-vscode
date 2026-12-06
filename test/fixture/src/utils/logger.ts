import { config } from './config';
export const logger = { info: (...a: unknown[]) => config.debug && console.log(...a) };
