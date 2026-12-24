import type { Site, SiteId } from '../site';
import { club, type Dress } from './club';
import { arena } from './arena';
import { festival } from './festival';
import { stadiumWith } from './stadium';
import { theatre } from './theatre';

export type { Dress };

const MAKE: Record<SiteId, (d: Dress) => Site> = { club, theatre, festival, arena, stadium: stadiumWith };

/** Set up a venue with whatever the crew brought along. */
export const venue = (id: SiteId, dress: Dress): Site => MAKE[id](dress);
