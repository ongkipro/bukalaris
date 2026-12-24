/** Pages that exist only for some records or a selection of them; their list is the page to land on. */
const RECORD_PAGE = /^(\/seller\/(?:billing|orders)(?=\/(?:invoices|print)(?:\/|$))|\/seller(?:\/[a-z-]+)*(?=\/\d))/;

/** Where another store opens after a switch: the same page for a list or a setting, the list for a record, which the other store does not have. The query stays behind, its filters may name records too. */
export function listPath(from: unknown): string {
  if (typeof from !== "string" || !/^\/seller(\/[a-z0-9-]+)*$/.test(from)) return "/seller";
  return RECORD_PAGE.exec(from)?.[1] ?? from;
}
