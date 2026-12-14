export function menuBookError(book) {
  if (!book || typeof book !== 'object') return 'Enter a weekly menu.';
  for (const field of ['week','aliases']) {
    if (!book[field] || typeof book[field] !== 'object' || Array.isArray(book[field])) return 'Invalid menu collection.';
  }
  if (Object.keys(book.week).length > 21 || Object.entries(book.week).some(([key,value]) =>
    !/^[0-6]:(breakfast|lunch|dinner)$/.test(key) || typeof value !== 'string' || value.length > 1000)) return 'Invalid weekly menu.';
  if (Object.keys(book.aliases).length > 100 || Object.entries(book.aliases).some(([key,value]) =>
    !key.trim() || key.length > 100 || ['constructor','prototype','__proto__'].includes(key) || typeof value !== 'string' || !value.trim() || value.length > 100)) return 'Use up to 100 short dish aliases.';
  return null;
}
