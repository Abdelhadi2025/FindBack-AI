export const campusZones = [
  { id: 'LUCIOLES', label: 'Site des Lucioles', latitude: 43.61714, longitude: 7.06451 },
  { id: 'TEMPLIERS', label: 'Campus des Templiers — zone centrale', latitude: 43.61517, longitude: 7.07151 },
  { id: 'LEARNING_CENTRE', label: 'Learning Centre — Bibliothèque', latitude: 43.61477, longitude: 7.07171 },
  { id: 'POLYTECH_A', label: 'Polytech — Bâtiment A', latitude: 43.61594, longitude: 7.07233 },
  { id: 'POLYTECH_C', label: 'Polytech — Bâtiment C', latitude: 43.61579, longitude: 7.07189 },
  { id: 'EURECOM', label: 'EURECOM', latitude: 43.614376, longitude: 7.070450 },
  { id: 'PARKING_P4', label: 'Parking P4 Bas', latitude: 43.61490, longitude: 7.07065 },
] as const;

export const listingCategories = [
  { id: 'ELECTRONICS', label: 'Électronique' },
  { id: 'KEYS', label: 'Clés et badges' },
  { id: 'BAGS', label: 'Sacs et bagages' },
  { id: 'CLOTHING', label: 'Vêtements et accessoires' },
  { id: 'DOCUMENTS', label: 'Documents et cartes' },
  { id: 'OTHER', label: 'Autre' },
] as const;

export const listingTypes = ['LOST', 'FOUND'] as const;
export const listingStatuses = ['ACTIVE', 'CLOSED'] as const;
export type ListingType = typeof listingTypes[number];
export type ListingStatus = typeof listingStatuses[number];

export const publicListingOptions = {
  zones: campusZones.map(({ id, label }) => ({ id, label })),
  categories: listingCategories,
};
