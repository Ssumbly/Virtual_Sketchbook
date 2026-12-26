import Shelf from "@/components/shelf";
import Wordmark from "@/components/wordmark";

export default function Home() {
  return (
    <main className="mx-auto flex min-h-dvh max-w-6xl flex-col gap-10 px-4 pt-14 pb-10 sm:gap-14 sm:px-10 sm:pt-20">
      <Wordmark />
      <Shelf />
    </main>
  );
}
