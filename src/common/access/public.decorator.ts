import { SetMetadata } from '@nestjs/common';

export const IS_PUBLIC_KEY = 'access:isPublic';

/** Opens a route, or every route of a controller, to requests without session. */
export const Public = () => SetMetadata(IS_PUBLIC_KEY, true);
