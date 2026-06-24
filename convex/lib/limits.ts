// Upper bound for organiser-facing list queries that return a plain array.
// Caps the worst-case read so a query never scans an unbounded table; these
// lists are bounded per parent (events per org, members per org, registrations
// per event) in practice, so the cap is comfortably above real-world sizes.
export const LIST_LIMIT = 500;
