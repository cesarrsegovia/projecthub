import { Injectable } from '@nestjs/common';
import { toCalendarDay } from '../domain/time-zone.js';
import { DashboardRepository } from '../persistence/dashboard.repository.js';

@Injectable()
export class TodayService {
  constructor(private readonly dashboard: DashboardRepository) {}

  /**
   * `YYYY-MM-DD`. Call it once in each request, so that midnight does not pass
   * in the middle. The instant is the one of the database, but the day is
   * calculated here: PostgreSQL does not know every time zone that `Intl` does.
   */
  async get(timeZone: string): Promise<string> {
    return toCalendarDay(await this.dashboard.readClock(), timeZone);
  }
}
