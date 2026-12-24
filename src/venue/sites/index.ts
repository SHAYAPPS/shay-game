import type { Site, SiteId } from '../site';
import { club, type Dress } from './club';
import { arena } from './arena';
import { festival } from './festival';
import { stadium } from './stadium';
import { theatre } from './theatre';

export type { Dress };

const MAKE: Partial<Record<SiteId, (d: Dress) => Site>> = { club, theatre, festival, arena };

/** Set up a venue with whatever the crew brought along. */
export const venue = (id: SiteId, dress: Dress): Site => MAKE[id]?.(dress) ?? stadium;
