// The reconciliation years: up to CLOSED_RECON_THROUGH they have gone out to
// tenants (methodology frozen, statements final); the year after is the DRAFT
// year, built from its rent rolls and the GL and stamped DRAFT everywhere.
// Client-safe. Move it forward once a year's statements go out.
export const CLOSED_RECON_THROUGH = 2025;
export const isDraftRecon = (year: number) => Number.isFinite(year) && year > CLOSED_RECON_THROUGH;
