/** Collect every page of a history read and drop duplicate IDs. */

export const SESSION_PAGE_SIZE = 500;

export async function collectPagedRecords<T extends { id: string }>(
  fetchPage: (skip: number, limit: number) => Promise<T[]>,
  pageSize: number = SESSION_PAGE_SIZE
): Promise<T[]> {
  const records: T[] = [];
  const seen = new Set<string>();
  let skip = 0;

  while (true) {
    const page = await fetchPage(skip, pageSize);
    for (const record of page) {
      if (seen.has(record.id)) continue;
      seen.add(record.id);
      records.push(record);
    }
    if (page.length < pageSize) return records;
    skip += pageSize;
  }
}
