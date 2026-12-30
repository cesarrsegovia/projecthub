import { APP_COMPOSITION } from './app.module.js';
import { logBoundaryEvent } from './common/logger.js';

export function setupFixtureApp(): typeof APP_COMPOSITION {
  logBoundaryEvent('app.setup');
  return APP_COMPOSITION;
}
