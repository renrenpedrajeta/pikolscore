// Keep the player portal and self-service joining available for future reuse.
// Umpire-managed rosters and TV/VS displays remain enabled independently.
export const PLAYER_PORTAL_ENABLED = false;
export const TV_PAIRING_ENABLED = false;
export const PLAYER_ENTRY_PATH = PLAYER_PORTAL_ENABLED ? '/player' : '/umpire';
