import {
  PageQueryDto,
  RankedPageQueryDto,
} from '../../../../common/pagination/index.js';
import { WITHOUT_DUE_DATE_RANK } from '../../domain/due-date-rank.js';
import { DEFAULT_TIME_ZONE, TimeZoneField } from './time-zone.decorator.js';

export class DashboardQueryDto {
  @TimeZoneField()
  timeZone: string = DEFAULT_TIME_ZONE;
}

export class ListDashboardProjectsQueryDto extends PageQueryDto {
  @TimeZoneField()
  timeZone: string = DEFAULT_TIME_ZONE;
}

export class ListMyTasksQueryDto extends RankedPageQueryDto(
  WITHOUT_DUE_DATE_RANK,
) {
  @TimeZoneField()
  timeZone: string = DEFAULT_TIME_ZONE;
}
