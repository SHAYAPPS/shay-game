import type { Show } from '../app/Show';
import { FULL_KIT, type SiteId } from '../venue/site';
import { venue } from '../venue/sites';
import type { Curtain } from './curtain';

export const VENUES: [SiteId, string][] = [['stadium', 'Stadium'], ['arena', 'Arena'], ['festival', 'Festival'], ['theatre', 'Theatre'], ['club', 'Club']];
export const freeRoom = (id: SiteId) => `${id}, free`;

/** The show that runs by itself has every light there is, in whichever place the person likes. */
export const freeShow = (show: Show, curtain: Curtain) => {
  const { venue: id, name } = show.settings;
  return curtain.change(freeRoom(id), () => show.visit(venue(id, { kit: FULL_KIT, name: name || 'Headliner' }), 1));
};
