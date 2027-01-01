/** The end of a page, clear of the phone's bottom menu. */
export default function Footer() {
  return (
    <footer className="border-t border-line bg-white pt-4 pb-24 sm:pb-4 text-center text-sm text-muted">
      <p>© {new Date().getFullYear()} Fetan Delivery</p>
      <a
        href="https://abdurazak.dev/"
        target="_blank"
        rel="noopener noreferrer"
        className="inline-flex min-h-10 items-center font-semibold hover:underline underline-offset-4"
      >
        Developed by Abdurazak
      </a>
    </footer>
  );
}
