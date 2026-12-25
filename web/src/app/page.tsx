import Sketchbook from "@/components/sketchbook";
import { demoDrawings } from "@/lib/drawings";

export default function Home() {
  return <Sketchbook drawings={demoDrawings} />;
}
