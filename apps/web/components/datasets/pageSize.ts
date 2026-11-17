/**
 * Items per page of a dataset's preview. A plain module, not a client one: the server page reads it too, and a value
 * exported from a 'use client' module reaches a server component as a reference, not as the value.
 */
export const ITEMS_PAGE = 20;
