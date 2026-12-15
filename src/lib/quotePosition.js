// Where the daily quote sits: the user's pick when it is one the picker
// offers, else the admin's position. A saved pref can be anything.
export const quotePositionFor = (pref, position) => (['off', 'top', 'bottom'].includes(pref) ? pref : position);
