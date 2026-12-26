// What the app-wide "open a statement" button needs, apart from the reader so the first screen stays small.

export interface StatementOpen {
  /** Read this file (or several screenshots of one statement) straight away. */
  files?: File[];
  /** Go on with a statement that was read before. */
  id?: string;
}

/** What a statement can be picked as. */
export const STATEMENT_FILES = 'application/pdf,.pdf,.csv,text/csv,text/plain,image/*';
