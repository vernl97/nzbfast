// Dashboard leaf: the writable half of the cross-domain service table.
//
// Domain modules assign their published functions here at the end of module
// evaluation; services.js holds the read-only forwarders callers import.
// Separate from services.js so neither file needs to import a domain back.
export const runtime = Object.create(null);
