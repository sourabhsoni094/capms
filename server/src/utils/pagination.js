/**
 * Parse ?page=&limit=&sort= into Mongo options. sort accepts "field" or "-field",
 * restricted to an allow-list so clients cannot sort on unindexed/private fields.
 */
export function parseListQuery(query, { allowedSort = ['createdAt'], defaultSort = '-createdAt' } = {}) {
  const page = Math.max(1, parseInt(query.page, 10) || 1);
  const limit = Math.min(100, Math.max(1, parseInt(query.limit, 10) || 20));
  let sortParam = typeof query.sort === 'string' ? query.sort : defaultSort;
  const field = sortParam.replace(/^-/, '');
  if (!allowedSort.includes(field)) sortParam = defaultSort;
  const sort = { [sortParam.replace(/^-/, '')]: sortParam.startsWith('-') ? -1 : 1 };
  return { page, limit, skip: (page - 1) * limit, sort };
}

export const pageMeta = ({ page, limit }, total) => ({
  page,
  limit,
  total,
  totalPages: Math.ceil(total / limit) || 1,
});

export const escapeRegex = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
