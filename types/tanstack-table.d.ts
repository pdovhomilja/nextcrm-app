import "@tanstack/react-table";

declare module "@tanstack/react-table" {
  // The type parameters have to match the library's own declaration.
  interface ColumnMeta<TData extends RowData, TValue> {
    /** The translated column name, for the "Toggle columns" menu. */
    title?: string;
  }
}
