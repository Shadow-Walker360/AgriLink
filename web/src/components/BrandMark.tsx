/** The AgriLink mark: a crate seen from above, with a maize-coloured centre. It takes its stroke colour from the text colour around it. */
export function BrandMark({ className }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 44 44" fill="none" aria-hidden="true">
      <path d="M8 13.5 21.8 5.5 36 13.5v16.8l-14.2 8.2L8 30.3V13.5Z" stroke="currentColor" strokeWidth="2.2" />
      <path d="m8.5 13.8 13.3 8 13.7-8M21.8 21.8v16.1" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" />
      <circle cx="21.8" cy="21.8" r="3.2" fill="#e2b13c" />
    </svg>
  );
}
