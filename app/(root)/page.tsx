import type { Metadata } from "next";
import LandingPage from "@/modules/home/landing-page";

export const metadata: Metadata = {
  title: { absolute: "Buildify — your ideas, built in the browser" },
  description: "Turn an idea into a working website with a browser code editor, live preview, and AI changes you review. Start with Google or GitHub.",
};

export default function RootPage() {
  return <LandingPage />;
}
