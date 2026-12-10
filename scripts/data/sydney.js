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

const STREETS = [
  'Crown', 'Oxford', 'King', 'Victoria', 'Glebe Point', 'Macleay', 'Bourke', 'Elizabeth', 'Pitt', 'Church',
  'George', 'Liverpool', 'Military', 'Beach', 'Park', 'Albert', 'Queen', 'Station', 'Gladstone', 'Kent',
  'Fitzroy', 'Mary', 'Bridge', 'Hill', 'Terrace', 'Walker', 'Anzac', 'Hampden', 'Carrington', 'Denison',
  'Llewellyn', 'Wentworth', 'Denison', 'Mount', 'Forest', 'Cleveland', 'Rowe', 'Lawson', 'Ross', 'Erskine',
];
const STREET_TYPES = ['St', 'Rd', 'Ave', 'Pde', 'Cres', 'Lane', 'Ct', 'Dr', 'Tce', 'Pl'];

const FEATURES = [
  'Air conditioning', 'Balcony', 'Courtyard', 'Garden', 'Pool', 'Renovated kitchen', 'Solar panels',
  'Harbour views', 'Ducted heating', 'Study', 'Built-in wardrobes', 'Secure parking', 'Lock-up garage',
  'Floorboards', 'Outdoor entertaining', 'Close to transport', 'Close to schools',
];

module.exports = { SUBURBS, STREETS, STREET_TYPES, FEATURES };
