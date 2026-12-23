/** Vector trace of docs/brand/logo-original.webp. Keep the proportions. */
const MARK = "M0 0h487v571H0zM142.5 151v408l200-140V11.5zM243 205.5l-43.5 76.5c-9 15.5-13.5 30.5-13.5 47.5a56.75 56.75 0 0 0 113.5 0c0-17-4.5-32-13.5-47.5z";

export function LogoMark({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 751 751" className={className} aria-hidden>
      <rect width="751" height="751" rx="170" fill="#02234f" />
      <path transform="translate(132 90)" fillRule="evenodd" fill="#ffffff" d={MARK} />
    </svg>
  );
}
