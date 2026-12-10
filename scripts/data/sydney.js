'use strict';

// Sydney suburbs with postcode and approximate centre coordinates [lat, lng].
// Street names are common Sydney street names combined at random, so the generated
// addresses are illustrative and must be verified before being used as real listings.
const SUBURBS = [
  { name: 'Surry Hills', postcode: '2010', lat: -33.8838, lng: 151.2104 },
  { name: 'Newtown', postcode: '2042', lat: -33.8977, lng: 151.1794 },
  { name: 'Bondi', postcode: '2026', lat: -33.8915, lng: 151.2767 },
  { name: 'Manly', postcode: '2095', lat: -33.7969, lng: 151.2843 },
  { name: 'Parramatta', postcode: '2150', lat: -33.815, lng: 151.0011 },
  { name: 'Chatswood', postcode: '2067', lat: -33.7969, lng: 151.1834 },
  { name: 'Ryde', postcode: '2112', lat: -33.815, lng: 151.104 },
  { name: 'Randwick', postcode: '2031', lat: -33.9145, lng: 151.2413 },
  { name: 'Marrickville', postcode: '2204', lat: -33.9106, lng: 151.1557 },
  { name: 'Strathfield', postcode: '2135', lat: -33.8723, lng: 151.083 },
  { name: 'Pyrmont', postcode: '2009', lat: -33.8706, lng: 151.195 },
  { name: 'Balmain', postcode: '2041', lat: -33.8565, lng: 151.1798 },
  { name: 'Coogee', postcode: '2034', lat: -33.9203, lng: 151.2586 },
  { name: 'Mosman', postcode: '2088', lat: -33.829, lng: 151.244 },
  { name: 'North Sydney', postcode: '2060', lat: -33.839, lng: 151.207 },
  { name: 'Burwood', postcode: '2134', lat: -33.877, lng: 151.104 },
  { name: 'Hurstville', postcode: '2220', lat: -33.9676, lng: 151.1015 },
  { name: 'Kogarah', postcode: '2217', lat: -33.965, lng: 151.133 },
  { name: 'Cronulla', postcode: '2230', lat: -34.057, lng: 151.152 },
  { name: 'Dee Why', postcode: '2099', lat: -33.7512, lng: 151.2865 },
  { name: 'Lane Cove', postcode: '2066', lat: -33.815, lng: 151.169 },
  { name: 'Epping', postcode: '2121', lat: -33.772, lng: 151.082 },
  { name: 'Hornsby', postcode: '2077', lat: -33.703, lng: 151.099 },
  { name: 'Penrith', postcode: '2750', lat: -33.751, lng: 150.694 },
  { name: 'Liverpool', postcode: '2170', lat: -33.92, lng: 150.923 },
  { name: 'Rozelle', postcode: '2039', lat: -33.86, lng: 151.17 },
  { name: 'Leichhardt', postcode: '2040', lat: -33.883, lng: 151.156 },
  { name: 'Ashfield', postcode: '2131', lat: -33.888, lng: 151.125 },
  { name: 'Zetland', postcode: '2017', lat: -33.91, lng: 151.21 },
  { name: 'Erskineville', postcode: '2043', lat: -33.901, lng: 151.19 },
  { name: 'Maroubra', postcode: '2035', lat: -33.95, lng: 151.24 },
  { name: 'Kingsford', postcode: '2032', lat: -33.925, lng: 151.228 },
];

// Real street names, grouped by the suburb they are in, so every generated address is in the suburb it is listed under.
// House numbers are random, so the full addresses are still illustrative and must be checked before use as real listings.
const STREETS_BY_SUBURB = {
  'Surry Hills': ['Crown St', 'Bourke St', 'Cleveland St', 'Elizabeth St', 'Riley St', 'Foveaux St'],
  'Newtown': ['King St', 'Enmore Rd', 'Missenden Rd', 'Australia St', 'Lennox St'],
  'Bondi': ['Campbell Pde', 'Hall St', 'Curlewis St', 'Gould St', 'Consett Ave'],
  'Manly': ['The Corso', 'Pittwater Rd', 'Sydney Rd', 'Wentworth St', 'Victoria Pde'],
  'Parramatta': ['Church St', 'George St', 'Macquarie St', 'Phillip St', 'Market St'],
  'Chatswood': ['Victoria Ave', 'Railway St', 'Anderson St', 'Archer St', 'Albert Ave'],
  'Ryde': ['Victoria Rd', 'Blaxland Rd', 'Devlin St', 'Church St'],
  'Randwick': ['Belmore Rd', 'Alison Rd', 'Avoca St', 'Darley Rd', 'Coogee St'],
  'Marrickville': ['Marrickville Rd', 'Illawarra Rd', 'Victoria Rd', 'Petersham Rd'],
  'Strathfield': ['The Boulevarde', 'Albert Rd', 'Homebush Rd', 'Redmyre Rd'],
  'Pyrmont': ['Harris St', 'Union St', 'Pyrmont St', 'Bulwara Rd'],
  'Balmain': ['Darling St', 'Terry St', 'Ann St', 'Mort St', 'Johnston St'],
  'Coogee': ['Arden St', 'Dolphin St', 'Carr St', 'Coogee Bay Rd'],
  'Mosman': ['Military Rd', 'Raglan St', 'Avenue Rd', 'Spit Rd'],
  'North Sydney': ['Miller St', 'Berry St', 'Ridge St', 'Walker St'],
  'Burwood': ['Burwood Rd', 'Shaftesbury Rd', 'Park Rd', 'Railway Pde'],
  'Hurstville': ['Forest Rd', 'Park Rd', 'Dora St', 'Ormond St'],
  'Kogarah': ['Rocky Point Rd', 'Railway Pde', 'Kensington St', 'Gray St'],
  'Cronulla': ['Cronulla St', 'Surf Rd', 'Gerrale St', 'Tonkin St'],
  'Dee Why': ['Pittwater Rd', 'Oaks Ave', 'Howard Ave', 'Fisher Rd'],
  'Lane Cove': ['Longueville Rd', 'Lane Cove Rd', 'Mowbray Rd', 'Burns Bay Rd'],
  'Epping': ['Beecroft Rd', 'Rawson Rd', 'Oxford Rd', 'Epping Rd'],
  'Hornsby': ['Pacific Hwy', 'George St', 'Hunter St', 'Florence St'],
  'Penrith': ['High St', 'Station St', 'Lawson St', 'Woodriff St'],
  'Liverpool': ['Macquarie St', 'George St', 'Bigge St', 'Terminus St'],
  'Rozelle': ['Darling St', 'Victoria Rd', 'Evans St', 'Balmain Rd'],
  'Leichhardt': ['Norton St', 'Marion St', 'Flood St', 'Parramatta Rd'],
  'Ashfield': ['Liverpool Rd', 'Frederick St', 'Holden St', 'Milton St'],
  'Zetland': ['Zetland Ave', 'Joynton Ave', 'Wellington St', 'Botany Rd'],
  'Erskineville': ['Erskineville Rd', 'Swanson St', 'Alice St', 'Ellen St'],
  'Maroubra': ['Maroubra Rd', 'Anzac Pde', 'Pacific Pde', 'Fitzgerald Ave'],
  'Kingsford': ['Anzac Pde', 'Barker St', 'Gardeners Rd', 'Dayman St'],
};


const FEATURES = [
  'Air conditioning', 'Balcony', 'Courtyard', 'Garden', 'Pool', 'Renovated kitchen', 'Solar panels',
  'Harbour views', 'Ducted heating', 'Study', 'Built-in wardrobes', 'Secure parking', 'Lock-up garage',
  'Floorboards', 'Outdoor entertaining', 'Close to transport', 'Close to schools',
];

module.exports = { SUBURBS, STREETS_BY_SUBURB, FEATURES };
