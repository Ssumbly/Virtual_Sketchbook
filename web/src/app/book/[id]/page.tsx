import { Suspense } from "react";
import Sketchbook from "@/components/sketchbook";

export default function BookPage({ params }: PageProps<"/book/[id]">) {
  return (
    <Suspense>
      {params.then(({ id }) => (
        <Sketchbook key={id} id={id} />
      ))}
    </Suspense>
  );
}
