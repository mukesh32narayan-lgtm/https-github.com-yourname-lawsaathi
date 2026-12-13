// Short court names for messages. Ids match advocate/index.html.
const NAMES = {
  sc: 'Supreme Court', 'hc-del': 'Delhi HC', 'hc-all': 'Allahabad HC', 'hc-ap': 'Andhra Pradesh HC', 'hc-bom': 'Bombay HC',
  'hc-cal': 'Calcutta HC', 'hc-cg': 'Chhattisgarh HC', 'hc-gau': 'Gauhati HC', 'hc-guj': 'Gujarat HC', 'hc-hp': 'Himachal Pradesh HC',
  'hc-jk': 'J&K and Ladakh HC', 'hc-jh': 'Jharkhand HC', 'hc-kar': 'Karnataka HC', 'hc-ker': 'Kerala HC', 'hc-mp': 'Madhya Pradesh HC',
  'hc-mad': 'Madras HC', 'hc-man': 'Manipur HC', 'hc-meg': 'Meghalaya HC', 'hc-ori': 'Orissa HC', 'hc-pat': 'Patna HC',
  'hc-ph': 'Punjab & Haryana HC', 'hc-raj': 'Rajasthan HC', 'hc-sik': 'Sikkim HC', 'hc-tel': 'Telangana HC', 'hc-tri': 'Tripura HC',
  'hc-utk': 'Uttarakhand HC', 'dc-th': 'Tis Hazari', 'dc-kkd': 'Karkardooma', 'dc-ph': 'Patiala House', 'dc-saket': 'Saket',
  'dc-rohini': 'Rohini', 'dc-dwarka': 'Dwarka', 'dc-rouse': 'Rouse Avenue'
};
export const courtShort = id => NAMES[id] || String(id || '');
