/** A continuous, responsive grid for list records. */
export default function RecordGrid({ children }) {
  return (
    <div className="grid grid-cols-1 bg-card sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-4 [&>*]:border-b [&>*]:border-e [&>*]:border-border/70">
      {children}
    </div>
  );
}
