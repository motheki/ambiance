import Link from "next/link";
import { buttonVariants } from "@/components/ui/button";
export default function NotFound() {
  return (
    <section className="py-20 text-center">
      <p className="font-mono text-sm text-primary">404 / OUT OF BOUNDS</p>
      <h1 className="my-4 text-3xl font-semibold">
        This page isn’t on the board.
      </h1>
      <p className="mb-7 text-muted-foreground">
        Head back to the draft room to make your next pick.
      </p>
      <Link href="/" className={buttonVariants()}>
        Back to draft room
      </Link>
    </section>
  );
}
